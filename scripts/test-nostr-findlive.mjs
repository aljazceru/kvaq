// Find ANY currently-live server with at least one tool — broad scan.
import { discoverServers, nostrMcpClient } from '../src/services/nostr-mcp.ts';
const log = (...a) => console.log(...a);
const RELAYS = ['wss://relay.damus.io', 'wss://relay.primal.net', 'wss://nos.lol'];

const servers = await discoverServers(RELAYS, 12000);
log(`discovered ${servers.length}; scanning ALL named ones for live servers…\n`);

// Every server that has a name (not just a truncated pubkey) and isn't localhost.
const candidates = servers.filter(s => !s.name.match(/^[0-9a-f]{12}…?$/));
log(`scanning ${candidates.length} named servers (90s timeout each, all 3 relays)…\n`);

let first = null;
for (const s of candidates) {
  const cfg = { id: `x_${s.pubkey.slice(0,10)}`, name: s.name, serverPubkey: s.pubkey, relayUrls: RELAYS, enabled: false };
  try {
    const conn = await nostrMcpClient.connect(cfg);
    if (conn.connected && conn.tools.length) {
      log(`✅ UP: ${s.name} — ${conn.tools.length} tools: ${conn.tools.map(t=>t.name).join(', ')}`);
      if (!first) first = { cfg, conn, s };
    } else {
      log(`✗ ${s.name}: ${conn.connected ? 'no tools' : (conn.error||'').slice(0,50)}`);
    }
  } catch (e) { log(`✗ ${s.name}: ${(e.message||'').slice(0,50)}`); }
  nostrMcpClient.disconnect(cfg.id);
  if (first) break; // stop after first success for speed
}

if (first) {
  const { cfg, conn, s } = first;
  log(`\n=== TESTING TOOL ON: ${s.name} ===`);
  // try each tool with empty args, report first that returns data
  for (const t of conn.tools.slice(0, 5)) {
    try {
      const out = await nostrMcpClient.callTool(cfg, t.name, {});
      log(`\n[${t.name}] → ${out.slice(0, 300)}`);
      break;
    } catch (e) { log(`[${t.name}] err: ${(e.message||'').slice(0,80)}`); }
  }
  nostrMcpClient.disconnect(cfg.id);
} else {
  log('\nNo live servers found in this scan.');
}
process.exit(0);
