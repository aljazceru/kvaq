// Host-side Nostr MCP connect test against a curated set of live servers.
// Run: node scripts/test-nostr-connect.mjs
import { discoverServers, nostrMcpClient } from '../src/services/nostr-mcp.ts';

const log = (...a) => console.log(...a);

const servers = await discoverServers(undefined, 9000);
log(`discovered ${servers.length} servers\n`);

// Prefer servers that look alive: have a website/about and a non-localhost site.
const ranked = servers
  .filter(s => s.website && !s.website.includes('localhost'))
  .slice(0, 8);

let connected = null;
for (const s of ranked) {
  log(`>>> ${s.name}  (${s.website})`);
  const cfg = { id: `t_${s.pubkey.slice(0, 8)}`, name: s.name, serverPubkey: s.pubkey, relayUrls: [s.relayUrl], enabled: false };
  try {
    const conn = await nostrMcpClient.connect(cfg);
    if (conn.connected) {
      log(`    ✅ CONNECTED — ${conn.tools.length} tools | serverInfo:`, conn.serverInfo);
      for (const t of conn.tools) log(`       • ${t.name}${t.description ? ' — ' + t.description.slice(0, 60) : ''}`);
      connected = { cfg, conn };
      break;
    }
    log(`    ❌ ${conn.error}`);
  } catch (e) { log(`    ❌ ${e.message || e}`); }
}

if (!connected) { log('\nNo server connected.'); process.exit(0); }

const { cfg, conn } = connected;
// Try to call a cheap read-only tool. Prefer ones that look read/search/fetch-like.
const pick = conn.tools.find(t => /search|fetch|get|list|detect|geo|weather/i.test(t.name)) || conn.tools[0];
log(`\n>>> calling "${pick.name}" …`);
const args = pick.inputSchema?.properties ? {} : {};
try {
  const out = await nostrMcpClient.callTool(cfg, pick.name, args);
  log('RESULT:\n' + (out.length > 800 ? out.slice(0, 800) + '…' : out));
} catch (e) { log('CALL FAILED: ' + (e.message || e)); }
nostrMcpClient.disconnect(cfg.id);
process.exit(0);
