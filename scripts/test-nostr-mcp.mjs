// Host-side test of Nostr MCP discovery + connection.
// Imports the REAL app source (Node 25 runs TS via type-stripping, global WebSocket).
// Run: node scripts/test-nostr-mcp.mjs
import { discoverServers, nostrMcpClient } from '../src/services/nostr-mcp.ts';

const log = (...a) => console.log(...a);

log('1) Discovering ContextVM servers (kind 11316) on bootstrap relays…');
const servers = await discoverServers(undefined, 10000);
log(`   found ${servers.length} server(s):\n`);
for (const s of servers.slice(0, 15)) {
  log(`   - ${s.name}`);
  log(`     pubkey: ${s.pubkey}`);
  log(`     relay:  ${s.relayUrl}`);
  if (s.about)   log(`     about:  ${s.about.slice(0, 80)}`);
  if (s.website) log(`     site:   ${s.website}`);
  log('');
}

if (servers.length === 0) {
  log('No servers discovered. Done.');
  process.exit(0);
}

// Try connecting to the first few servers and listing their tools.
const candidates = servers.slice(0, 4);
let connected = null;
for (const s of candidates) {
  log(`2) Connecting to "${s.name}" via ${s.relayUrl} …`);
  const cfg = {
    id: `t_${s.pubkey.slice(0, 8)}`,
    name: s.name,
    serverPubkey: s.pubkey,
    relayUrls: [s.relayUrl],
    enabled: false,
  };
  try {
    const conn = await nostrMcpClient.connect(cfg);
    if (conn.connected) {
      log(`   ✅ connected — ${conn.tools.length} tool(s)`);
      if (conn.serverInfo) log(`   serverInfo:`, conn.serverInfo);
      for (const t of conn.tools) {
        log(`   • ${t.name}${t.description ? ' — ' + t.description.slice(0, 70) : ''}`);
      }
      connected = { cfg, conn };
      break;
    } else {
      log(`   ❌ ${conn.error}`);
    }
  } catch (e) {
    log(`   ❌ ${e.message || e}`);
  }
}

if (connected) {
  const { cfg, conn } = connected;
  // Pick the first tool and call it with empty args (safe-ish read tools).
  const tool = conn.tools[0];
  log(`\n3) Calling tool "${tool.name}" …`);
  try {
    const out = await nostrMcpClient.callTool(cfg, tool.name, {});
    log('   result:\n' + (out.length > 600 ? out.slice(0, 600) + '…' : out));
  } catch (e) {
    log('   ❌ ' + (e.message || e));
  }
  nostrMcpClient.disconnect(cfg.id);
} else {
  log('\nCould not connect to any candidate server.');
}
process.exit(0);
