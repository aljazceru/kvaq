/**
 * Kvaq — Tool definitions & execution
 * Built-in tools + MCP remote tool routing (HTTP + Nostr).
 */
import type { ToolCall, MCPServerConfig } from '../types';
import { mcpClient } from './mcp';
import { nostrMcpClient } from './nostr-mcp';
import type { NostrMCPServerConfig } from './nostr-mcp';
import { extractToolCalls, parseToolArgs } from './tool-parse';

// ─── Built-in Tools ────────────────────────────────────────────────

export const TOOLS: Record<string, (args: Record<string, any>) => string> = {
  calculator: (a) => {
    try {
      const expr = (a.expression || '').replace(/[^0-9+\-*/.()% ]/g, '');
      if (!expr) return 'Error: empty expression';
      // ponytail: expr is sanitized to digits/operators above; safe to eval via Function.
      // eslint-disable-next-line no-new-func
      const r = Function('"use strict";return (' + expr + ')')();
      return `Result: ${r}`;
    } catch { return 'Error in calculation'; }
  },
  weather: (a) => {
    const conditions = ['Sunny 22°C', 'Rainy 15°C', 'Cloudy 18°C', 'Partly cloudy 20°C'];
    return `Weather in ${a.location || 'Unknown'}: ${conditions[Math.floor(Math.random() * conditions.length)]}`;
  },
  search: (a) => {
    const q = a.query || 'unknown';
    return `Search results for "${q}":\n1. Wikipedia - ${q}\n2. Latest news about ${q}\n3. ${q} - Reference Guide`;
  },
  datetime: () => new Date().toLocaleString(),
};

// ─── Tool Prompt Generation ────────────────────────────────────────

/** Build the tool-use instruction for the system prompt, including MCP tools. */
export function buildToolPrompt(
  mcpTools: Array<{ name: string; description?: string; inputSchema?: any }>,
): string {
  const builtin = [
    { name: 'calculator', params: 'expression: string', desc: 'Evaluate a math expression', when: 'the user asks for a calculation or math result' },
    { name: 'weather', params: 'location: string', desc: 'Get weather for a location', when: 'the user asks about weather, temperature, or forecast' },
    { name: 'search', params: 'query: string', desc: 'Search the web', when: 'the user asks about current events, facts, or anything you do not know' },
    { name: 'datetime', params: '', desc: 'Current date and time', when: 'the user asks the time or date' },
  ];
  const remote = mcpTools.map(t => {
    const props = t.inputSchema?.properties;
    const params = props
      ? Object.entries(props).map(([k, v]: [string, any]) => `${k}: ${v.type || 'string'}`).join(', ')
      : '';
    return { name: t.name, params, desc: t.description || 'Remote tool', when: triggerFor(t) };
  });
  const all = [...builtin, ...remote];

  const lines = [
    'You have tools. Use them whenever they can answer the user\'s question — do NOT guess or say you cannot help if a tool exists for the task. You MUST call the tool first, then answer using its result.',
    '',
    '## How to call a tool',
    'Reply with EXACTLY ONE line and nothing else (no greeting, no thinking, no explanation, no quotes around it):',
    '    [TOOL: tool_name {"param": "value"}]',
    'For a tool that takes no arguments, use empty braces: [TOOL: tool_name {}]',
    'After I reply with the tool result, give the final answer to the user in plain language.',
    '',
    '## Tools',
  ];
  for (const t of all) {
    const sig = t.params ? `(${t.params})` : '()';
    const desc = t.desc.replace(/\.+$/, '');
    lines.push(`- ${t.name}${sig} — ${desc}. CALL THIS WHEN: ${t.when}.`);
  }

  // Concrete few-shot examples — small models follow examples far more reliably
  // than prose rules. Use the first two real tools if present.
  lines.push('', '## Examples');
  const examples = remote.length >= 2 ? remote.slice(0, 2) : remote.length === 1 ? [remote[0], builtin[0]] : [builtin[2], builtin[3]];
  for (const t of examples) {
    const q = exampleQuestion(t);
    const arg = t.params ? exampleArgs(t) : '{}';
    lines.push(`User: ${q}`);
    lines.push(`Assistant: [TOOL: ${t.name} ${arg}]`);
  }

  return lines.join('\n');
}

/** Heuristic "when to call" hint from a tool's name/description. */
function triggerFor(t: { name: string; description?: string; inputSchema?: any }): string {
  const d = `${t.name} ${t.description || ''}`.toLowerCase();
  if (/price|bitcoin|btc|crypto|stock|ticker|rate/.test(d)) return 'the user asks about a price, rate, or market value';
  if (/weather|temperature|forecast/.test(d)) return 'the user asks about weather';
  if (/time|date|clock/.test(d)) return 'the user asks the time or date';
  if (/search|web|lookup|find|query/.test(d)) return 'the user asks for information you do not already know';
  if (/stat|count|number|total|how many/.test(d)) return 'the user asks for a count, total, or statistic';
  if (/location|geo|place|where|map|route/.test(d)) return 'the user asks about a place or location';
  return 'the user\'s question matches what this tool does';
}

function exampleQuestion(t: { name: string; params: string; desc: string }): string {
  const d = `${t.name} ${t.desc}`.toLowerCase();
  if (/price|bitcoin|btc|crypto|stock/.test(d)) return 'What is bitcoin trading at right now?';
  if (/weather/.test(d)) return 'What is the weather in Tokyo?';
  if (/time|date/.test(d)) return 'What time is it?';
  if (/stat|count|spot|how many/.test(d)) return 'How many are there in total?';
  return `Tell me about it using the ${t.name} tool`;
}

function exampleArgs(t: { name: string; params: string }): string {
  const p = t.params || '';
  if (/location/.test(p)) return '{"location": "Tokyo"}';
  if (/query/.test(p)) return '{"query": "example"}';
  if (/expression/.test(p)) return '{"expression": "2+2"}';
  return '{}';
}

// ─── Tool Call Processing ──────────────────────────────────────────

/**
 * Extract and execute tool calls from a model response.
 * Handles built-in tools (sync), HTTP MCP tools, and Nostr MCP tools.
 */
export async function processToolCalls(
  response: string,
  toolsEnabled: boolean,
  mcpServers: MCPServerConfig[] = [],
  nostrServers: NostrMCPServerConfig[] = [],
  /** Fired right before each tool executes, so the UI can show live progress. */
  onToolStart?: (name: string, kind: 'nostr' | 'http' | 'builtin') => void,
): Promise<{ cleaned: string; toolCalls: ToolCall[] }> {
  const toolCalls: ToolCall[] = [];
  let cleaned = response;

  if (!toolsEnabled) return { cleaned, toolCalls };

  // Build HTTP MCP tool lookup
  const mcpToolMap = new Map<string, MCPServerConfig>();
  for (const server of mcpServers) {
    if (!server.enabled) continue;
    const conn = mcpClient.getConnection(server.id);
    if (conn?.connected) {
      for (const tool of conn.tools) {
        mcpToolMap.set(tool.name, server);
      }
    }
  }

  // Build Nostr MCP tool lookup
  const nostrToolMap = new Map<string, NostrMCPServerConfig>();
  for (const server of nostrServers) {
    if (!server.enabled) continue;
    const conn = nostrMcpClient.getConnection(server.id);
    if (conn?.connected) {
      for (const tool of conn.tools) {
        nostrToolMap.set(tool.name, server);
      }
    }
  }

  // Extract tool calls with brace-balanced scanning so args containing `}`
  // (nested objects, strings with closing braces) are not truncated — the old
  // regex `(\{[^}]*\})` stopped at the first `}` and corrupted real MCP calls.
  const rawCalls = extractToolCalls(response);
  for (const rc of rawCalls) {
    try {
      // Small on-device models frequently emit nearly-valid JSON with unquoted
      // keys or unquoted string values (e.g. {message:banana} or {a: 5}). Try
      // strict parse first, then fall back to a tolerant repair so legitimate
      // tool calls still execute instead of being silently dropped.
      const args = parseToolArgs(rc.argsRaw);

      let result: string;
      let source: 'nostr' | 'http' | 'builtin' = 'builtin';
      let serverName: string | undefined;

      // Check Nostr MCP first (more specific)
      const nostrServer = nostrToolMap.get(rc.name);
      if (nostrServer) {
        source = 'nostr';
        // Prefer the server's announced name (its real identity) over the user's local label.
        const conn = nostrMcpClient.getConnection(nostrServer.id);
        serverName = conn?.serverInfo?.name || nostrServer.name;
        onToolStart?.(rc.name, 'nostr');
        try {
          result = await nostrMcpClient.callTool(nostrServer, rc.name, args);
        } catch (e: any) {
          result = `Error (Nostr): ${e.message || String(e)}`;
        }
      } else {
        // Then HTTP MCP
        const mcpServer = mcpToolMap.get(rc.name);
        if (mcpServer) {
          source = 'http'; serverName = mcpServer.name;
          onToolStart?.(rc.name, 'http');
          try {
            result = await mcpClient.callTool(mcpServer, rc.name, args);
          } catch (e: any) {
            result = `Error (HTTP MCP): ${e.message || String(e)}`;
          }
        } else {
          // Built-in tool
          const fn = TOOLS[rc.name];
          if (fn) {
            onToolStart?.(rc.name, 'builtin');
            result = fn(args);
          } else {
            continue; // unknown tool, skip (marker still stripped below)
          }
        }
      }

      toolCalls.push({ name: rc.name, args: rc.argsRaw, result, source, serverName });
    } catch { /* ignore malformed tool calls */ }
  }

  // Remove every extracted tool-call span from the visible text (reverse order
  // so earlier indices stay valid), then strip any leftover malformed markers
  // so raw tool-call syntax never leaks into the chat.
  for (let i = rawCalls.length - 1; i >= 0; i--) {
    const rc = rawCalls[i];
    cleaned = cleaned.slice(0, rc.start) + cleaned.slice(rc.end);
  }
  cleaned = cleaned.replace(/\[TOOL:\s*[^\]]*\]/g, '').trim();

  // Strip common "thinking" / tool-planning text that small models emit *before*
  // the [TOOL] marker (e.g. "searching the web for information on agorism",
  // "I will use the search tool to find...", "Let me look that up...").
  // This keeps the final assistant content clean and focused on the actual answer.
  cleaned = cleaned.replace(
    /^\s*(?:(?:[Ii]\s*(?:am|will|need to|should|have to|am going to)?\s*)?(?:search|searching|use|using|call|calling|query|querying|look|looking|check|checking|retriev|retrieving|find|finding|let me).*?(?:[\.\!\?\n]|$))+/i,
    ''
  ).trim();

  // Also strip any echoed RAG context prefixes that the model might repeat into its reply
  // (RAG is injected in system prompt; we don't want Source "xx": ... or "Additional context..." blocks in user output).
  cleaned = cleaned.replace(
    /^(?:Additional context from the user's private documents|Source "[^"]+":\s*.*?\n?|Use (?:the|this) (?:above |additional )?context|Relevant context from your documents)+/i,
    ''
  ).trim();

  // Empty content is valid (e.g. model emitted only tool calls); the UI hides an empty bubble.
  return { cleaned, toolCalls: toolCalls.length ? toolCalls : [] };
}

// parseToolArgs + extractToolCalls live in ./tool-parse (pure, unit-tested).
