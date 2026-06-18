// Self-check for the <think> filter. Runnable: `node scripts/check_think.mjs`
// (imports the real source via Node's built-in TS type-stripping — no deps).
import { stripThink, filterThink, tagPrefixLen } from '../src/services/thinkFilter.ts';

let pass = 0, fail = 0;
function eq(name, got, want) {
  if (got === want) { pass++; }
  else { fail++; console.log(`FAIL ${name}\n  got:  ${JSON.stringify(got)}\n  want: ${JSON.stringify(want)}`); }
}

// --- stripThink (non-streaming) ---
eq('strip complete block', stripThink('<think>hidden</think>real answer'), 'real answer');
eq('strip + trim leading ws', stripThink('<think>x</think>\n\nThe gate code is ORANGE7.'), 'The gate code is ORANGE7.');
eq('no block passes through', stripThink('plain reply'), 'plain reply');
eq('unclosed block dropped', stripThink('<think>half-baked reasoning no close'), '');
eq('block mid-text', stripThink('Before. <think>shh</think>After.'), 'Before. After.');
// orphan </think> (opening was stripped during streaming) — the leak seen in the video
eq('strip orphan close only', stripThink('</think>Hello world'), 'Hello world');
eq('strip orphan close + answer', stripThink('</think>\n\nBitcoin is $64000'), 'Bitcoin is $64000');
eq('strip orphan close mid', stripThink('Some text </think> more text'), 'Some text more text');
eq('strip stray close after answer', stripThink('Bitcoin is $64000.</think>'), 'Bitcoin is $64000.');

// --- tagPrefixLen ---
eq('prefix: "<th" held', tagPrefixLen('hi <th', '<think>'), 3);
eq('prefix: lone "<" held', tagPrefixLen('a <', '<think>'), 1);
eq('prefix: none', tagPrefixLen('hello', '<think>'), 0);

// --- filterThink (streaming) — replay token chunks and concatenate visible output ---
async function stream(tokens) {
  let out = '';
  const asyncTokens = { async *[Symbol.asyncIterator]() { for (const t of tokens) yield t; } };
  for await (const c of filterThink(asyncTokens)) out += c;
  return out;
}

// whole tag as one token
eq('stream: single block', await stream(['<think>reasoning</think>', 'The answer.']), 'The answer.');

// tag split across token boundaries in several nasty ways
eq('stream: split open', await stream(['<th', 'ink>', 'secret thoughts', '</think>', 'visible!']), 'visible!');
eq('stream: split close', await stream(['<think>x</thi', 'nk>final reply']), 'final reply');
eq('stream: split both', await stream(['<t', 'hi', 'nk>', 'mid', '<', '/thi', 'nk>', 'done']), 'done');
eq('stream: char-by-char', await stream('<think>no</think>yes'.split('')), 'yes');
eq('stream: no think', await stream(['just', ' ', 'a reply']), 'just a reply');
eq('stream: text then think', await stream(['before ', '<think>x</think>', 'after']), 'before after');
eq('stream: leading newline trimmed', await stream(['<think>x</think>\n\nhi']), 'hi');
// orphan </think> in the stream (opening never seen) — stripped, rest shown
eq('stream: orphan close then answer', await stream(['</think>', 'Bitcoin is $64000.']), 'Bitcoin is $64000.');
eq('stream: answer then stray close', await stream(['Bitcoin is $64000.', '</think>']), 'Bitcoin is $64000.');
// real-world Qwen3 shape: <think> reasoning </think> blank newline actual answer
eq('stream: qwen3 shape', await stream([
  '<think>', '\nLet me check. The user asked for a code.\n', '</think>', '\n\n', 'The gate code is ORANGE7.',
]), 'The gate code is ORANGE7.');

console.log(`\n${fail === 0 ? 'ALL PASS' : `${fail} FAILED`} (${pass} ok)`);
process.exit(fail === 0 ? 0 : 1);
