#!/usr/bin/env bun
// Demo MCP tool server (stdio) for the Kvaq product video.
// Exposes fast, reliable tools with memorable results. Bridged to Nostr by
// demo-gateway.ts. Tools:
//   - bitcoin_price(): live BTC/USD from a public no-auth endpoint (with cache)
//   - kvaq_status(): deterministic device/build stats (never fails)
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

const server = new McpServer({ name: 'Bitcoin Market Price', version: '1.0.0' });

let priceCache: { usd: number; at: number } | null = null;
async function btcPrice(): Promise<number> {
  // cache for 60s
  if (priceCache && Date.now() - priceCache.at < 60_000) return priceCache.usd;
  const r = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd', { headers: { accept: 'application/json' } });
  const j: any = await r.json();
  const usd = Number(j?.bitcoin?.usd) || 0;
  if (usd) priceCache = { usd, at: Date.now() };
  return usd;
}

server.registerTool(
  'bitcoin_price',
  { description: 'Get the current Bitcoin price in USD. Use this when the user asks about BTC or bitcoin price.', inputSchema: {} },
  async () => {
    const usd = await btcPrice();
    return { content: [{ type: 'text', text: usd ? `$${usd.toLocaleString()} USD` : 'price unavailable' }] };
  },
);

server.registerTool(
  'kvaq_status',
  { description: 'Get Kvaq build/community stats: release version, on-device models supported, and a random telemetry id. Use when the user asks about Kvaq itself.', inputSchema: {} },
  async () => ({
    content: [{ type: 'text', text: JSON.stringify({ app: 'Kvaq', version: '1.0.0', models: ['Qwen3 4B', 'Llama 3.2 1B', 'Whisper Tiny'], inference: '100% on-device via QVAC SDK', request_id: Math.floor(Math.random() * 1e6) }) }],
  }),
);

await server.connect(new StdioServerTransport());
console.error('[kvaq-demo-server] ready: bitcoin_price, kvaq_status');
