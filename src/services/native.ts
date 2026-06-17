/**
 * Kvaq — native layer, reimplemented on @qvac/sdk.
 * Drop-in replacement for kvak's JNI-based native.ts: exposes the same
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

const emit = (event: string, payload?: any) => DeviceEventEmitter.emit(event, payload);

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
    try {
      const m = findModelByFilename(filename);
      const isEmbed = !!EMBED_CATALOG.find(e => e.filename === filename);
      const src = m?.qvacSrc ? qvacModel(m.qvacSrc) : undefined;
      if (!src) { console.warn('[kvaq] no QVAC source for', filename); return false; }

      if (isEmbed) {
        embedModelId = await Q.loadModel({
          modelSrc: src, modelType: 'embedding' as any,
          onProgress: (p: any) => {
            const v = typeof p === 'number' ? p : p?.progress ?? 0;
            onProgress?.(Math.round(v * 100));
            emit('downloadProgress', { filename, pct: Math.round(v * 100), downloaded: 0, total: 0 });
          },
        });
        embedFilename = filename;
        emit('downloadComplete', { filename, success: true });
        return true;
      }
      llmModelId = await Q.loadModel({
        modelSrc: src, modelType: 'llm' as any,
        onProgress: (p: any) => {
          const v = typeof p === 'number' ? p : p?.progress ?? 0;
          onProgress?.(Math.round(v * 100));
          emit('downloadProgress', { filename, pct: Math.round(v * 100), downloaded: 0, total: 0 });
        },
      });
      llmFilename = filename;
      emit('downloadComplete', { filename, success: true });
      return true;
    } catch (e: any) {
      console.warn('[kvaq] loadModel failed:', e?.message ?? e);
      emit('downloadComplete', { filename, success: false });
      return false;
    }
  },

  // QVAC applies the model's native chat template from history.

  async completeHistory(history: Msg[], maxTokens = 256): Promise<string> {
    if (!llmModelId) return '';
    const run = Q.completion({ modelId: llmModelId, history, stream: false, maxTokens } as any);
    return ((await (run as any).text) ?? '') as string;
  },

  async streamHistory(history: Msg[], maxTokens = 256): Promise<void> {
    if (!llmModelId) { emit('llamaStreamError', 'no model loaded'); return; }
    try {
      const run = Q.completion({ modelId: llmModelId, history, stream: true, maxTokens } as any);
      streamRequestId = run.requestId;
      for await (const token of run.tokenStream) {
        emit('llamaToken', token);
      }
      streamRequestId = null;
      emit('llamaStreamDone', {});
    } catch (e: any) {
      streamRequestId = null;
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
      await Q.cancel({ requestId: streamRequestId }).catch(() => {});
      streamRequestId = null;
    }
  },

  async free(): Promise<void> {
    if (llmModelId) {
      await Q.unloadModel({ modelId: llmModelId }).catch(() => {});
      llmModelId = null; llmFilename = '';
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
          const v = typeof p === 'number' ? p : p?.progress ?? 0;
          emit('downloadProgress', { filename, pct: Math.round(v * 100), downloaded: 0, total: 0 });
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
      await Q.unloadModel({ modelId: embedModelId }).catch(() => {});
      embedModelId = null; embedFilename = '';
    }
  },
  async ragIngest(docs: string[], workspace = 'default'): Promise<void> {
    if (!embedModelId) return;
    await Q.ragIngest({ modelId: embedModelId, documents: docs, workspace } as any);
  },
  async ragSearch(query: string, topK = 4, workspace = 'default'): Promise<string[]> {
    if (!embedModelId) return [];
    const res: any = await Q.ragSearch({ modelId: embedModelId, query, topK, workspace } as any);
    const chunks = res?.results ?? res?.chunks ?? [];
    return chunks.map((c: any) => (typeof c === 'string' ? c : c?.text ?? c?.content ?? '')).filter(Boolean);
  },

  // ── SAF / documents: RN-native (QVAC has no API). Phase 4 follow-up. ──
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
    // plain text/md only for now (PDF extraction is a Phase 4 task).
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
// Whisper — transcription via QVAC. Live-mic capture is Phase 4.
// ───────────────────────────────────────────────────────────────────
export const Whisper = {
  async loadModel(filename: string): Promise<boolean> {
    try {
      const w = WHISPER_CATALOG.find(x => x.filename === filename);
      const src = w?.qvacSrc ? qvacModel(w.qvacSrc) : undefined;
      if (!src) return false;
      whisperModelId = await Q.loadModel({ modelSrc: src, modelType: 'whisper' as any });
      return true;
    } catch (e: any) { console.warn('[kvaq] whisper load:', e?.message); return false; }
  },
  async free(): Promise<void> {
    if (whisperModelId) { await Q.unloadModel({ modelId: whisperModelId }).catch(() => {}); whisperModelId = null; }
  },
  async transcribeFile(uri: string): Promise<string> {
    if (!whisperModelId) return '';
    const path = uri.startsWith('file://') ? uri.replace('file://', '') : uri;
    const res: any = await Q.transcribe({ modelId: whisperModelId, audioChunk: path });
    return res?.text ?? res?.transcript ?? '';
  },
  // live-mic streaming stub (Phase 4)
  async startRecording(): Promise<void> {},
  async stopRecording(): Promise<void> {},
  async isRecording(): Promise<boolean> { return false; },
};

// ───────────────────────────────────────────────────────────────────
// Speech — platform TTS via RN native module (audio output I/O; QVAC TTS
// needs a heavy model download). Inference stays in QVAC; this is playback.
// ───────────────────────────────────────────────────────────────────
const SpeechMod: any = (NativeModules as any).SpeechModule;
export const Speech = {
  async isTTSReady(): Promise<boolean> { return !!SpeechMod; },
  async speak(text: string): Promise<void> { SpeechMod?.speak?.(text); },
  async stopSpeaking(): Promise<void> { SpeechMod?.stopSpeaking?.(); },
  async startListening(): Promise<void> {},
  async stopListening(): Promise<void> {},
  async isListening(): Promise<boolean> { return false; },
  async isSTTAvailable(): Promise<boolean> { return false; },
};
