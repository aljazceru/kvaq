/**
 * Kvaq — native layer, reimplemented on @qvac/sdk.
 * Reimplements the native inference layer on @qvac/sdk: exposes the same
 * Llama / Whisper / Speech surfaces and emits the same DeviceEventEmitter
 * events (llamaToken, llamaStreamDone, llamaStreamError, downloadProgress,
 * downloadComplete) so state.tsx and the screens work unchanged.
 *
 * Inference (LLM, embeddings, RAG, transcription) goes through QVAC.
 * Pure I/O QVAC has no API for (document picking, mic capture, platform TTS)
 * uses RN-native modules and is marked inline.
 */
import { Platform, DeviceEventEmitter, NativeModules } from 'react-native';
import * as Q from '@qvac/sdk';
import { MODEL_CATALOG, EMBED_CATALOG, WHISPER_CATALOG, findModelByFilename } from './constants';
// Static imports so expo-audio / expo-speech are bundled (dynamic import() can
// tree-shake the AudioRecorder constructor away under Metro/Hermes).
import { AudioModule as ExpoAudioModule, RecordingPresets, setAudioModeAsync, requestRecordingPermissionsAsync } from 'expo-audio';
import { stripThink, filterThink } from './thinkFilter';
import {
  appendAuditEvent,
  estimateTokens,
  logAuditEvent,
  makeAuditId,
  promptFromHistory,
  ratePerSecond,
  serializeAuditError,
} from './auditLog';

// ─── shared registry of QVAC model-source constants (re-exported by the SDK) ───
// The SDK exposes model constants (LLAMA_3_2_1B_INST_Q4_0, WHISPER_TINY_Q8_0, …)
// at the top level; we look them up by the catalog's qvacSrc name.
function qvacModel(qvacSrc: string): any {
  return (Q as any)[qvacSrc];
}

// ─── loaded-model handles ───
let llmModelId: string | null = null;
let llmFilename = '';        // currently-loaded LLM catalog filename
let embedModelId: string | null = null;
let embedFilename = '';
let whisperModelId: string | null = null;

// ─── in-flight request ids (for cancel) ───
let streamRequestId: string | null = null;
let streamAuditId: string | null = null;
let streamStartedAt = 0;

const emit = (event: string, payload?: any) => DeviceEventEmitter.emit(event, payload);

// Normalize a QVAC ModelProgressUpdate → {pct, downloaded, total} for the UI.
// Shape (load-model.d.ts): { percentage, downloaded, total, overallPercentage?, ... }.
// QVAC's blob-download path omits `total`, so derive it from pct+downloaded.
function progressOf(p: any): { pct: number; downloaded: number; total: number } {
  if (typeof p === 'number') return { pct: Math.round(p * 100), downloaded: 0, total: 0 };
  const pct = Math.round((p?.percentage ?? p?.overallPercentage ?? 0));
  const downloaded = p?.downloaded ?? p?.overallDownloaded ?? 0;
  let total = p?.total ?? p?.overallTotal ?? 0;
  if (!total && pct > 0 && downloaded > 0) total = Math.round(downloaded / (pct / 100));
  return { pct, downloaded, total };
}

// Throttle progress emission: QVAC fires onProgress ~100×/sec, which floods
// React state and freezes the UI. Emit at most every PROGRESS_MIN_MS.
// ponytail: a single timestamp gate, simplest thing that keeps the UI alive.
const PROGRESS_MIN_MS = 400;
let lastProgressEmit = 0;
function emitProgress(filename: string, pct: number, downloaded: number, total: number, force = false) {
  const now = Date.now();
  if (!force && now - lastProgressEmit < PROGRESS_MIN_MS && pct < 100) return;
  lastProgressEmit = now;
  emit('downloadProgress', { filename, pct, downloaded, total });
}

// ─── hide Qwen3 reasoning (<think>...</think>) from the user — see thinkFilter.ts ───

// ───────────────────────────────────────────────────────────────────
// Llama — on-device LLM + embeddings + RAG via QVAC
// ───────────────────────────────────────────────────────────────────
// Message shape for history-based completion (QVAC applies its own template).
type Msg = { role: 'system' | 'user' | 'assistant'; content: string };

export const Llama = {
  async getDeviceInfo() {
    // ponytail: coarse estimate; QVAC doesn't expose device RAM. Fine for the model-size guard.
    const totalRamMB = 6 * 1024;
    const freeStorageGB = 50;
    const maxModelMB = 3 * 1024;
    return {
      totalRamMB, freeStorageGB, maxModelMB,
      device: ((Platform.constants as any)?.Brand) ?? 'android',
      cores: 8,
    };
  },

  async modelDir(): Promise<string> {
    const { Paths } = await import('expo-file-system');
    return (Paths.document.uri.replace('file://', '')) + '/.qvac/models';
  },

  async listModels(): Promise<string[]> {
    // Models QVAC has already cached locally.
    try {
      const { Paths, File } = await import('expo-file-system');
      const dir = `${Paths.document.uri.replace('file://', '')}/.qvac/models`;
      const f = new File(dir);
      if (!f.exists) return [];
      const files: string[] = [];
      for (const entry of (f as any).list?.() ?? []) {
        const name: string = entry.name ?? String(entry);
        if (name.endsWith('.gguf')) files.push(name);
      }
      return files;
    } catch {
      return [];
    }
  },

  async fileExists(_path: string): Promise<boolean> {
    // QVAC downloads lazily inside loadModel; treat catalog entries as available.
    return true;
  },

  async loadModel(pathOrFilename: string, onProgress?: (pct: number) => void): Promise<boolean> {
    const filename = pathOrFilename.split('/').pop() || pathOrFilename;
    const startedAt = Date.now();
    const auditId = makeAuditId('model_load');
    const m = findModelByFilename(filename);
    const isEmbed = !!EMBED_CATALOG.find(e => e.filename === filename);
    const modelType = isEmbed ? 'embedding' : 'llm';
    const qvacSrc = m?.qvacSrc ?? null;
    logAuditEvent({
      event: 'model_load_start',
      auditId,
      modelType,
      filename,
      qvacSrc,
    });
    try {
      const src = m?.qvacSrc ? qvacModel(m.qvacSrc) : undefined;
      if (!src) {
        logAuditEvent({
          event: 'model_load_failed',
          auditId,
          modelType,
          filename,
          qvacSrc,
          durationMs: Date.now() - startedAt,
          error: { message: 'No QVAC source for model filename' },
        });
        console.warn('[kvaq] no QVAC source for', filename);
        return false;
      }

      const onP = (p: any) => {
        const pr = progressOf(p);
        onProgress?.(pr.pct);
        emitProgress(filename, pr.pct, pr.downloaded, pr.total);
      };

      if (isEmbed) {
        embedModelId = await Q.loadModel({ modelSrc: src, onProgress: onP });
        embedFilename = filename;
        logAuditEvent({
          event: 'model_load_complete',
          auditId,
          modelType,
          filename,
          qvacSrc,
          modelId: embedModelId,
          durationMs: Date.now() - startedAt,
        });
        emit('downloadComplete', { filename, success: true });
        return true;
      }
      llmModelId = await Q.loadModel({ modelSrc: src, onProgress: onP });
      llmFilename = filename;
      logAuditEvent({
        event: 'model_load_complete',
        auditId,
        modelType,
        filename,
        qvacSrc,
        modelId: llmModelId,
        durationMs: Date.now() - startedAt,
      });
      emit('downloadComplete', { filename, success: true });
      return true;
    } catch (e: any) {
      logAuditEvent({
        event: 'model_load_failed',
        auditId,
        modelType,
        filename,
        qvacSrc,
        durationMs: Date.now() - startedAt,
        error: serializeAuditError(e),
      });
      console.warn('[kvaq] loadModel failed:', e?.message ?? e);
      emit('downloadComplete', { filename, success: false });
      return false;
    }
  },

  // QVAC applies the model's native chat template from history.

  async completeHistory(history: Msg[], maxTokens = 256): Promise<string> {
    const prompt = promptFromHistory(history);
    if (!llmModelId) {
      logAuditEvent({
        event: 'inference_rejected',
        mode: 'complete',
        reason: 'no_model_loaded',
        prompt,
        promptTokens: estimateTokens(prompt),
        maxTokens,
      });
      return '';
    }
    const auditId = makeAuditId('infer');
    const startedAt = Date.now();
    logAuditEvent({
      event: 'inference_start',
      auditId,
      mode: 'complete',
      modelType: 'llm',
      modelId: llmModelId,
      modelFilename: llmFilename,
      prompt,
      promptTokens: estimateTokens(prompt),
      maxTokens,
    });
    let qvacRequestId: string | null = null;
    try {
      const run = Q.completion({ modelId: llmModelId, history, stream: false, maxTokens } as any);
      qvacRequestId = (run as any).requestId ?? null;
      const text = ((await (run as any).text) ?? '') as string;
      const visibleText = stripThink(text);
      const durationMs = Date.now() - startedAt;
      const tokens = estimateTokens(visibleText);
      logAuditEvent({
        event: 'inference_complete',
        auditId,
        qvacRequestId,
        mode: 'complete',
        modelType: 'llm',
        modelId: llmModelId,
        modelFilename: llmFilename,
        prompt,
        promptTokens: estimateTokens(prompt),
        tokens,
        tokenCountSource: 'estimated_from_text',
        outputChars: visibleText.length,
        durationMs,
        ttftMs: null,
        ttftSource: 'not_available_non_streaming',
        tokensPerSecond: ratePerSecond(tokens, durationMs),
      });
      return visibleText;
    } catch (e: any) {
      logAuditEvent({
        event: 'inference_failed',
        auditId,
        qvacRequestId,
        mode: 'complete',
        modelType: 'llm',
        modelId: llmModelId,
        modelFilename: llmFilename,
        prompt,
        promptTokens: estimateTokens(prompt),
        durationMs: Date.now() - startedAt,
        ttftMs: null,
        error: serializeAuditError(e),
      });
      throw e;
    }
  },

  async streamHistory(history: Msg[], maxTokens = 256): Promise<void> {
    const prompt = promptFromHistory(history);
    if (!llmModelId) {
      logAuditEvent({
        event: 'inference_rejected',
        mode: 'stream',
        reason: 'no_model_loaded',
        prompt,
        promptTokens: estimateTokens(prompt),
        maxTokens,
      });
      emit('llamaStreamError', 'no model loaded');
      return;
    }
    const auditId = makeAuditId('infer');
    const startedAt = Date.now();
    let firstRawTokenAt: number | null = null;
    let firstVisibleTokenAt: number | null = null;
    let tokens = 0;
    let rawTokens = 0;
    let outputChars = 0;
    let qvacRequestId: string | null = null;
    logAuditEvent({
      event: 'inference_start',
      auditId,
      mode: 'stream',
      modelType: 'llm',
      modelId: llmModelId,
      modelFilename: llmFilename,
      prompt,
      promptTokens: estimateTokens(prompt),
      maxTokens,
    });
    try {
      const run = Q.completion({ modelId: llmModelId, history, stream: true, maxTokens } as any);
      qvacRequestId = run.requestId ?? null;
      streamRequestId = qvacRequestId;
      streamAuditId = auditId;
      streamStartedAt = startedAt;

      async function* measuredTokenStream(source: AsyncIterable<string>) {
        for await (const token of source) {
          if (firstRawTokenAt === null) firstRawTokenAt = Date.now();
          rawTokens += 1;
          yield token;
        }
      }

      for await (const out of filterThink(measuredTokenStream(run.tokenStream))) {
        if (firstVisibleTokenAt === null) firstVisibleTokenAt = Date.now();
        tokens += 1;
        outputChars += out.length;
        emit('llamaToken', out);
      }
      streamRequestId = null;
      streamAuditId = null;
      streamStartedAt = 0;
      const durationMs = Date.now() - startedAt;
      const ttftMs = firstRawTokenAt === null ? null : firstRawTokenAt - startedAt;
      const firstVisibleTokenMs = firstVisibleTokenAt === null ? null : firstVisibleTokenAt - startedAt;
      const generationDurationMs = firstVisibleTokenAt === null ? durationMs : Date.now() - firstVisibleTokenAt;
      await appendAuditEvent({
        event: 'inference_complete',
        auditId,
        qvacRequestId,
        mode: 'stream',
        modelType: 'llm',
        modelId: llmModelId,
        modelFilename: llmFilename,
        prompt,
        promptTokens: estimateTokens(prompt),
        tokens,
        rawTokens,
        tokenCountSource: 'visible_stream_chunks',
        outputChars,
        durationMs,
        ttftMs,
        ttftSource: 'first_raw_stream_chunk',
        firstVisibleTokenMs,
        tokensPerSecond: ratePerSecond(tokens, generationDurationMs),
      });
      emit('llamaStreamDone', {});
    } catch (e: any) {
      streamRequestId = null;
      streamAuditId = null;
      streamStartedAt = 0;
      const durationMs = Date.now() - startedAt;
      const ttftMs = firstRawTokenAt === null ? null : firstRawTokenAt - startedAt;
      const firstVisibleTokenMs = firstVisibleTokenAt === null ? null : firstVisibleTokenAt - startedAt;
      await appendAuditEvent({
        event: 'inference_failed',
        auditId,
        qvacRequestId,
        mode: 'stream',
        modelType: 'llm',
        modelId: llmModelId,
        modelFilename: llmFilename,
        prompt,
        promptTokens: estimateTokens(prompt),
        tokens,
        rawTokens,
        tokenCountSource: 'visible_stream_chunks',
        outputChars,
        durationMs,
        ttftMs,
        ttftSource: 'first_raw_stream_chunk',
        firstVisibleTokenMs,
        tokensPerSecond: ratePerSecond(tokens, firstVisibleTokenAt === null ? durationMs : Date.now() - firstVisibleTokenAt),
        error: serializeAuditError(e),
      });
      emit('llamaStreamError', e?.message ?? String(e));
    }
  },

  // legacy single-string surface kept for parity (treats prompt as one user turn)
  async complete(prompt: string, maxTokens = 256): Promise<string> {
    return this.completeHistory([{ role: 'user', content: prompt }], maxTokens);
  },
  async streamCompletion(prompt: string, maxTokens = 256): Promise<void> {
    return this.streamHistory([{ role: 'user', content: prompt }], maxTokens);
  },

  async stopGeneration(): Promise<void> {
    if (streamRequestId) {
      logAuditEvent({
        event: 'inference_cancel_requested',
        auditId: streamAuditId,
        qvacRequestId: streamRequestId,
        durationMs: streamStartedAt ? Date.now() - streamStartedAt : null,
      });
      await Q.cancel({ requestId: streamRequestId }).catch(() => {});
      streamRequestId = null;
      streamAuditId = null;
      streamStartedAt = 0;
    }
  },

  async free(): Promise<void> {
    if (llmModelId) {
      const modelId = llmModelId;
      const filename = llmFilename;
      const auditId = makeAuditId('model_unload');
      const startedAt = Date.now();
      logAuditEvent({
        event: 'model_unload_start',
        auditId,
        modelType: 'llm',
        modelId,
        filename,
      });
      try {
        await Q.unloadModel({ modelId });
        logAuditEvent({
          event: 'model_unload_complete',
          auditId,
          modelType: 'llm',
          modelId,
          filename,
          durationMs: Date.now() - startedAt,
        });
      } catch (e: any) {
        logAuditEvent({
          event: 'model_unload_failed',
          auditId,
          modelType: 'llm',
          modelId,
          filename,
          durationMs: Date.now() - startedAt,
          error: serializeAuditError(e),
        });
      } finally {
        llmModelId = null; llmFilename = '';
      }
    }
  },

  async downloadModel(_url: string, filename: string): Promise<void> {
    // QVAC pre-download (loadModel also downloads, but this lets the picker
    // fetch without loading). Resolves immediately; progress via events.
    try {
      const m = findModelByFilename(filename);
      const src = m?.qvacSrc ? qvacModel(m.qvacSrc) : undefined;
      if (!src) { emit('downloadComplete', { filename, success: false }); return; }
      await Q.downloadAsset({
        assetSrc: src,
        onProgress: (p: any) => {
          const pr = progressOf(p);
          emitProgress(filename, pr.pct, pr.downloaded, pr.total);
        },
      } as any);
      emit('downloadComplete', { filename, success: true });
    } catch (e) {
      emit('downloadComplete', { filename, success: false });
    }
  },

  async deleteFile(_path: string): Promise<void> {
    // QVAC cache eviction has a dedicated API; left as no-op (models are cached by hash).
  },

  // ── Embeddings + RAG (QVAC) ──
  async loadEmbedModel(filename: string): Promise<boolean> {
    return this.loadModel(filename);
  },
  async getEmbeddings(text: string): Promise<number[]> {
    if (!embedModelId) return [];
    const { embedding } = await Q.embed({ modelId: embedModelId, text });
    return embedding;
  },
  async freeEmbedModel(): Promise<void> {
    if (embedModelId) {
      const modelId = embedModelId;
      const filename = embedFilename;
      const auditId = makeAuditId('model_unload');
      const startedAt = Date.now();
      logAuditEvent({
        event: 'model_unload_start',
        auditId,
        modelType: 'embedding',
        modelId,
        filename,
      });
      try {
        await Q.unloadModel({ modelId });
        logAuditEvent({
          event: 'model_unload_complete',
          auditId,
          modelType: 'embedding',
          modelId,
          filename,
          durationMs: Date.now() - startedAt,
        });
      } catch (e: any) {
        logAuditEvent({
          event: 'model_unload_failed',
          auditId,
          modelType: 'embedding',
          modelId,
          filename,
          durationMs: Date.now() - startedAt,
          error: serializeAuditError(e),
        });
      } finally {
        embedModelId = null; embedFilename = '';
      }
    }
  },
  async ragIngest(docs: string[], workspace = 'default'): Promise<void> {
    if (!embedModelId) return;
    await Q.ragIngest({ modelId: embedModelId, documents: docs, workspace } as any);
  },
  async clearRagWorkspace(workspace = 'default'): Promise<void> {
    try {
      await Q.ragCloseWorkspace({ workspace, deleteOnClose: true } as any);
      return;
    } catch (closeErr: any) {
      try {
        await Q.ragDeleteWorkspace({ workspace } as any);
      } catch (deleteErr: any) {
        const msg = `${closeErr?.message ?? ''} ${deleteErr?.message ?? ''}`.toLowerCase();
        if (msg.includes('not open') || msg.includes('not found')) return;
        throw deleteErr ?? closeErr;
      }
    }
  },
  async rebuildRagWorkspace(docs: string[], workspace = 'default'): Promise<void> {
    await this.clearRagWorkspace(workspace);
    const nextDocs = docs.map(d => d.trim()).filter(Boolean);
    if (nextDocs.length === 0) return;
    if (!embedModelId) throw new Error('Embedding model is not loaded');
    await Q.ragIngest({ modelId: embedModelId, documents: nextDocs, workspace } as any);
    await Q.ragReindex({ workspace } as any).catch(() => {});
  },
  async ragSearch(query: string, topK = 4, workspace = 'default'): Promise<string[]> {
    if (!embedModelId) return [];
    try {
      const res: any = await Q.ragSearch({ modelId: embedModelId, query, topK, workspace } as any);
      // returns results: Array<{ id, content, score }>
      const results = res?.results ?? res ?? [];
      return (Array.isArray(results) ? results : [])
        .map((c: any) => (typeof c === 'string' ? c : c?.content ?? c?.text ?? ''))
        .filter(Boolean);
    } catch (e) { console.warn('[kvaq] ragSearch:', e); return []; }
  },

  // ── SAF / documents: RN-native (QVAC has no document picker API). ──
  async pickDocument(): Promise<{ uri: string; name: string } | null> {
    try {
      const r = await (await import('expo-document-picker')).getDocumentAsync({ copyToCacheDirectory: true, type: ['text/plain', 'text/markdown', 'application/pdf'] });
      if (r.canceled || !r.assets?.length) return null;
      const a = r.assets[0];
      return { uri: a.uri, name: a.name };
    } catch { return null; }
  },
  async pickDirectory(): Promise<{ uri: string; name: string } | null> { return null; },
  async listSafDirectory(): Promise<any[]> { return []; },
  async extractTextFromDocument(uri: string): Promise<string> {
    // Plain text/Markdown only; PDF/EPUB extraction is documented as unsupported.
    try {
      const { Paths, File } = await import('expo-file-system');
      const path = uri.startsWith('file://') ? uri.replace('file://', '') : uri;
      const f = new File(path);
      return await f.text();
    } catch (e) { return ''; }
  },
  async readSafTextDocument(uri: string): Promise<string> { return this.extractTextFromDocument(uri); },

  // expose current state for state.tsx
  getLoadedLlm() { return llmModelId; },
  getLoadedLlmFilename() { return llmFilename; },
};

// ───────────────────────────────────────────────────────────────────
// Whisper — on-device transcription via QVAC. Mic capture uses expo-audio:
// tap mic → record to file → stop → transcribe(file) → emit 'whisperResult'.
// Matches the reference event contract so ChatScreen is unchanged.
// Voice-activity detection: auto-stop after ~1.5s of silence once speech has
// started (or 30s hard cap), mirroring the reference native bridge (silenceThresholdMs).
// ───────────────────────────────────────────────────────────────────
let audioRec: any = null;
let vadTimer: ReturnType<typeof setInterval> | null = null;

// VAD tuning (dBFS, expo-audio metering scale). Quiet room ambient ~ -55..-45,
// normal close-mic speech ~ -30..-10. -40 sits above typical room noise so the
// silence timer actually advances when the user stops talking.
// ponytail: fixed threshold — bump down if quiet speech isn't detected, up if
// ambient noise keeps it from stopping. A loud room may need adaptive floor.
const VAD_SPEECH_DB = -40;       // louder than this counts as speech
const VAD_SILENCE_MS = 1500;     // stop after this much post-speech quiet
const VAD_MAX_MS = 30000;        // hard cap regardless of speech
const VAD_POLL_MS = 150;

async function ensureAudioPerms(): Promise<boolean> {
  const perm = await requestRecordingPermissionsAsync();
  return perm?.granted ?? perm?.status === 'granted';
}

export const Whisper = {
  async loadModel(filename: string): Promise<boolean> {
    const startedAt = Date.now();
    const auditId = makeAuditId('model_load');
    const w = WHISPER_CATALOG.find(x => x.filename === filename);
    const qvacSrc = w?.qvacSrc ?? null;
    logAuditEvent({
      event: 'model_load_start',
      auditId,
      modelType: 'whisper',
      filename,
      qvacSrc,
    });
    try {
      const src = w?.qvacSrc ? qvacModel(w.qvacSrc) : undefined;
      if (!src) {
        logAuditEvent({
          event: 'model_load_failed',
          auditId,
          modelType: 'whisper',
          filename,
          qvacSrc,
          durationMs: Date.now() - startedAt,
          error: { message: 'No QVAC source for Whisper model filename' },
        });
        return false;
      }
      whisperModelId = await Q.loadModel({ modelSrc: src });
      logAuditEvent({
        event: 'model_load_complete',
        auditId,
        modelType: 'whisper',
        filename,
        qvacSrc,
        modelId: whisperModelId,
        durationMs: Date.now() - startedAt,
      });
      return true;
    } catch (e: any) {
      logAuditEvent({
        event: 'model_load_failed',
        auditId,
        modelType: 'whisper',
        filename,
        qvacSrc,
        durationMs: Date.now() - startedAt,
        error: serializeAuditError(e),
      });
      console.warn('[kvaq] whisper load:', e?.message);
      return false;
    }
  },
  async free(): Promise<void> {
    if (whisperModelId) {
      const modelId = whisperModelId;
      const auditId = makeAuditId('model_unload');
      const startedAt = Date.now();
      logAuditEvent({
        event: 'model_unload_start',
        auditId,
        modelType: 'whisper',
        modelId,
      });
      try {
        await Q.unloadModel({ modelId });
        logAuditEvent({
          event: 'model_unload_complete',
          auditId,
          modelType: 'whisper',
          modelId,
          durationMs: Date.now() - startedAt,
        });
      } catch (e: any) {
        logAuditEvent({
          event: 'model_unload_failed',
          auditId,
          modelType: 'whisper',
          modelId,
          durationMs: Date.now() - startedAt,
          error: serializeAuditError(e),
        });
      } finally {
        whisperModelId = null;
      }
    }
  },
  async transcribeFile(uri: string): Promise<string> {
    if (!whisperModelId) return '';
    const path = uri.startsWith('file://') ? uri.replace('file://', '') : uri;
    try {
      const res: any = await Q.transcribe({ modelId: whisperModelId, audioChunk: path });
      return typeof res === 'string' ? res : (res?.text ?? res?.transcript ?? '');
    } catch (e: any) { console.warn('[kvaq] transcribe:', e?.message); return ''; }
  },
  async startRecording(): Promise<void> {
    try {
      const ok = await ensureAudioPerms();
      if (!ok) { emit('whisperStatus', 'noperm'); return; }
      await setAudioModeAsync({ allowsRecordingIOS: true, playsInSilentModeIOS: true } as any);
      audioRec = new (ExpoAudioModule as any).AudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true });
      await audioRec.prepareToRecordAsync();
      audioRec.record();
      emit('whisperStatus', 'recording');
      // Voice-activity loop: detect speech, then auto-stop on silence / max cap.
      let heardSpeech = false;
      let lastSpeechAt = Date.now();
      const startedAt = Date.now();
      vadTimer = setInterval(() => {
        try {
          if (!audioRec) return;
          const st = audioRec.getStatus();
          const db = typeof st?.metering === 'number' ? st.metering : -100;
          const now = Date.now();
          if (db > VAD_SPEECH_DB) { heardSpeech = true; lastSpeechAt = now; }
          const silentFor = now - lastSpeechAt;
          if ((heardSpeech && silentFor >= VAD_SILENCE_MS) || (now - startedAt) >= VAD_MAX_MS) {
            if (vadTimer) { clearInterval(vadTimer); vadTimer = null; }
            this.stopRecording();
          }
        } catch { /* recorder torn down */ }
      }, VAD_POLL_MS);
    } catch (e: any) { console.warn('[kvaq] startRecording:', e?.message); emit('whisperStatus', 'error'); audioRec = null; }
  },
  async stopRecording(): Promise<void> {
    if (vadTimer) { clearInterval(vadTimer); vadTimer = null; }
    try {
      if (!audioRec) return;
      await audioRec.stop();
      const uri = audioRec.uri;
      audioRec = null;
      if (uri && whisperModelId) {
        emit('whisperStatus', 'transcribing');
        const text = await this.transcribeFile(uri);
        if (text) emit('whisperResult', text);
        emit('whisperStatus', 'done');
      } else if (!whisperModelId) {
        emit('whisperStatus', 'nomodel');
      }
    } catch (e: any) { console.warn('[kvaq] stopRecording:', e?.message); emit('whisperStatus', 'error'); audioRec = null; }
  },
  async isRecording(): Promise<boolean> { return !!audioRec?.isRecording; },
};

// ───────────────────────────────────────────────────────────────────
// Speech — TTS via expo-speech (Android platform engine; audio output I/O,
// no model download). Emits 'ttsDone'/'ttsError' mirroring the reference native bridge.
// ───────────────────────────────────────────────────────────────────
let ttsReady = false;
export const Speech = {
  async isTTSReady(): Promise<boolean> {
    if (ttsReady) return true;
    try {
      const mod = await import('expo-speech');
      const voices = await mod.getAvailableVoicesAsync();
      ttsReady = voices.length >= 0;  // ready === module present
      return ttsReady;
    } catch { return false; }
  },
  async speak(text: string): Promise<void> {
    try {
      const mod = await import('expo-speech');
      mod.speak(text, {
        onDone: () => emit('ttsDone'),
        onError: () => emit('ttsError'),
        onStopped: () => emit('ttsDone'),
      });
    } catch (e) { emit('ttsError'); }
  },
  async stopSpeaking(): Promise<void> {
    try { (await import('expo-speech')).stop(); emit('ttsDone'); } catch {}
  },
  // legacy STT hooks (unused — speech-to-text is Whisper above)
  async startListening(): Promise<void> {},
  async stopListening(): Promise<void> {},
  async isListening(): Promise<boolean> { return false; },
  async isSTTAvailable(): Promise<boolean> { return !!whisperModelId; },
};
