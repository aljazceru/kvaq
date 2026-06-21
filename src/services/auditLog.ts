/**
 * Structured local audit log for demo and debugging runs.
 *
 * Stored as JSONL in the app document directory:
 *   .kvaq/audit-log.jsonl
 */
import { Directory, File, Paths } from 'expo-file-system';

type AuditValue =
  | string
  | number
  | boolean
  | null
  | AuditValue[]
  | { [key: string]: AuditValue | undefined };

export type AuditEventInput = {
  event: string;
  [key: string]: AuditValue | undefined;
};

type HistoryMessage = {
  role: string;
  content: string;
};

const AUDIT_DIR = '.kvaq';
const AUDIT_FILE = 'audit-log.jsonl';
const MAX_LOG_BYTES = 1024 * 1024;
const RETAIN_LOG_BYTES = 768 * 1024;
const MAX_PROMPT_CHARS = 8000;

const sessionId = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
let auditCounter = 0;
let writeQueue: Promise<void> = Promise.resolve();

function auditDirectory(): Directory {
  return new Directory(Paths.document, AUDIT_DIR);
}

function auditFile(): File {
  return new File(auditDirectory(), AUDIT_FILE);
}

function ensureAuditFile(): File {
  const dir = auditDirectory();
  dir.create({ intermediates: true, idempotent: true });

  const file = new File(dir, AUDIT_FILE);
  if (!file.exists) file.create({ intermediates: true });
  return file;
}

async function rotateIfNeeded(file: File) {
  if (file.size <= MAX_LOG_BYTES) return;

  const existing = await file.text().catch(() => '');
  const retained = existing.slice(-RETAIN_LOG_BYTES);
  const firstFullLine = retained.indexOf('\n');
  file.write(firstFullLine >= 0 ? retained.slice(firstFullLine + 1) : retained);
}

async function appendLine(line: string) {
  const file = ensureAuditFile();
  await rotateIfNeeded(file);
  file.write(line, { append: true });
}

function auditJsonReplacer(_key: string, value: unknown) {
  if (value instanceof Error) return serializeAuditError(value);
  if (typeof value === 'number' && !Number.isFinite(value)) return null;
  return value;
}

export function makeAuditId(prefix: string): string {
  auditCounter = (auditCounter + 1) % Number.MAX_SAFE_INTEGER;
  return `${prefix}_${Date.now().toString(36)}_${auditCounter.toString(36)}`;
}

export function limitAuditText(text: string, maxChars = MAX_PROMPT_CHARS): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars)}\n... [truncated ${text.length - maxChars} chars]`;
}

export function promptFromHistory(history: HistoryMessage[]): string {
  return limitAuditText(
    history.map(m => `${m.role.toUpperCase()}:\n${m.content}`).join('\n\n'),
  );
}

export function estimateTokens(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return Math.max(1, Math.ceil(trimmed.length / 4));
}

export function ratePerSecond(count: number, durationMs: number): number {
  if (count <= 0 || durationMs <= 0) return 0;
  return Number((count / (durationMs / 1000)).toFixed(2));
}

export function serializeAuditError(error: unknown): { message: string; name?: string; stack?: string } {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
      stack: error.stack,
    };
  }
  return { message: String(error) };
}

export function appendAuditEvent(event: AuditEventInput): Promise<void> {
  const entry = {
    ts: new Date().toISOString(),
    schemaVersion: 1,
    sessionId,
    ...event,
  };
  const line = `${JSON.stringify(entry, auditJsonReplacer)}\n`;
  const write = writeQueue.then(() => appendLine(line));
  writeQueue = write.catch(err => {
    console.warn('[kvaq] audit log write failed:', err?.message ?? err);
  });
  return write;
}

export function logAuditEvent(event: AuditEventInput): void {
  appendAuditEvent(event).catch(err => {
    console.warn('[kvaq] audit log write failed:', err?.message ?? err);
  });
}

export async function getAuditLogText(): Promise<string> {
  const file = auditFile();
  if (!file.exists) return '';
  return file.text();
}

export async function clearAuditLog(): Promise<void> {
  const file = ensureAuditFile();
  file.write('');
}

export function getAuditLogUri(): string {
  return auditFile().uri;
}
