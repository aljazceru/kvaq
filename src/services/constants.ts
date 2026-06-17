/**
 * Kvaq — Model catalogs.
 * On QVAC, models load from the QVAC registry via exported constants.
 * Each catalog entry carries the QVAC model-source constant name (resolved
 * lazily in native.ts to avoid importing every model up front).
 */
import type { ModelInfo, WhisperModelInfo } from '../types';

// QVAC model-source constant names (see @qvac/sdk dist/models/registry/models.js)
export const MODEL_CATALOG: (ModelInfo & { qvacSrc: string })[] = [
  { id: 'llama3.2-1b', name: 'Llama 3.2 1B', quant: 'Q4_0', sizeMB: 889, description: "Meta's 1B. Fast, native tool use.", url: '', filename: 'llama-3.2-1b-inst-q4_0', template: 'llama3', qvacSrc: 'LLAMA_3_2_1B_INST_Q4_0' },
  { id: 'qwen3-600m', name: 'Qwen3 600M', quant: 'Q4', sizeMB: 400, description: 'Ultra-fast. Good for testing.', url: '', filename: 'qwen3-600m-inst-q4', template: 'qwen', qvacSrc: 'QWEN3_600M_INST_Q4' },
  { id: 'qwen3-4b', name: 'Qwen3 4B', quant: 'Q4_K_M', sizeMB: 2500, description: 'Strong reasoning. Needs ≥8GB RAM.', url: '', filename: 'qwen3-4b-inst-q4_k_m', template: 'qwen', qvacSrc: 'QWEN3_4B_INST_Q4_K_M' },
];

export const WHISPER_CATALOG: (WhisperModelInfo & { qvacSrc: string })[] = [
  { id: 'whisper-tiny', name: 'Tiny', sizeMB: 42, description: 'Fastest. Decent accuracy.', url: '', filename: 'whisper-tiny-q8_0', qvacSrc: 'WHISPER_TINY_Q8_0' },
  { id: 'whisper-base', name: 'Base', sizeMB: 78, description: 'Best balance. Recommended.', url: '', filename: 'whisper-base-q8_0', qvacSrc: 'WHISPER_BASE_Q8_0' },
  { id: 'whisper-small', name: 'Small', sizeMB: 300, description: 'Highest accuracy. Slower.', url: '', filename: 'whisper-small-q8_0', qvacSrc: 'WHISPER_SMALL_Q8_0' },
];

export const EMBED_CATALOG: (ModelInfo & { qvacSrc: string })[] = [
  { id: 'embedgemma-300m', name: 'EmbeddingGemma 300M', quant: 'Q4_0', sizeMB: 200, description: 'Lightweight on-device embeddings for RAG.', url: '', filename: 'embedgemma-300m-q4_0', template: 'simple', qvacSrc: 'EMBEDDINGGEMMA_300M_Q4_0' },
];

export const SYSTEM_PROMPT_DEFAULT = 'You are Kvaq, a helpful AI running on-device via QVAC.';

// lookup helpers
export function findModelByFilename(filename: string) {
  return [...MODEL_CATALOG, ...EMBED_CATALOG].find(m => m.filename === filename);
}
export function findModelByQvacSrc(qvacSrc: string) {
  return [...MODEL_CATALOG, ...EMBED_CATALOG].find(m => m.qvacSrc === qvacSrc);
}
export function findWhisperByQvacSrc(qvacSrc: string) {
  return WHISPER_CATALOG.find(m => m.qvacSrc === qvacSrc);
}
