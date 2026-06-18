/**
 * Hide Qwen3 reasoning (<think>…</think>) from the user.
 *
 * Reasoning models emit a <think>…</think> block before the real reply; we
 * show only the final answer. The streaming path needs a state machine
 * because the tag can be split across tokens (e.g. '<th' | 'ink>').
 */

const THINK_OPEN = '<think>';
const THINK_CLOSE = '</think>';

/** Length of the longest suffix of `buf` that is a proper prefix of `tag`. */
export function tagPrefixLen(buf: string, tag: string): number {
  const max = Math.min(buf.length, tag.length - 1);
  for (let i = max; i > 0; i--) {
    if (tag.startsWith(buf.slice(buf.length - i))) return i;
  }
  return 0;
}

/** Full-text strip for the non-streaming path. */
export function stripThink(s: string): string {
  return s
    .replace(/<think>[\s\S]*?<\/think>\s*/g, '') // complete <think>…</think> block
    .replace(/<think>[\s\S]*$/g, '')              // trailing unclosed <think> (ran out of tokens)
    .replace(/<\/think>\s*/g, '')                  // orphan </think> (opening was stripped during stream)
    .trimStart();
}

/**
 * Pure async generator: feed tokens in, yield only the visible reply chunks.
 * Leading whitespace before the first visible char is trimmed.
 */
export async function* filterThink(tokens: AsyncIterable<string>): AsyncGenerator<string> {
  let buf = '';          // unconsumed text (pending tag detection)
  let inThink = false;   // inside a <think>…</think> block
  let started = false;   // first visible char emitted? (ltrim leading ws)

  for await (const token of tokens) {
    buf += token;
    let out = '';
    for (let progress = true; progress;) {
      progress = false;
      if (inThink) {
        const end = buf.indexOf(THINK_CLOSE);
        if (end !== -1) {
          buf = buf.slice(end + THINK_CLOSE.length);
          inThink = false;
          progress = true;
        } else if (buf.length > THINK_CLOSE.length) {
          // drop the front; keep only enough tail to catch a split close tag
          buf = buf.slice(buf.length - THINK_CLOSE.length);
        }
      } else {
        const start = buf.indexOf(THINK_OPEN);
        if (start !== -1) {
          out += buf.slice(0, start);
          buf = buf.slice(start + THINK_OPEN.length);
          inThink = true;
          progress = true;
        } else {
          // Orphan </think> with no opening (the opening was never emitted, e.g.
          // model starts mid-think or emits a stray close). Strip it and keep going.
          const orphan = buf.indexOf(THINK_CLOSE);
          if (orphan !== -1) {
            out += buf.slice(0, orphan);
            buf = buf.slice(orphan + THINK_CLOSE.length);
            progress = true;
          } else {
            const holdOpen = tagPrefixLen(buf, THINK_OPEN);
            const holdClose = tagPrefixLen(buf, THINK_CLOSE);
            const hold = Math.max(holdOpen, holdClose);
            out += buf.slice(0, buf.length - hold);
            buf = buf.slice(buf.length - hold);
          }
        }
      }
    }
    if (!started) {
      out = out.replace(/^\s+/, '');
      if (out) started = true;
    }
    if (out) yield out;
  }

  if (!inThink && buf) {
    let f = buf;
    if (!started) f = f.replace(/^\s+/, '');
    if (f) yield f;
  }
}
