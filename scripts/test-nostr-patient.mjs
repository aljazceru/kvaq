// PATIENT Nostr MCP scan: long timeout, multi-relay per server, retry.
// Run: node scripts/test-nostr-patient.mjs
import { discoverServers, nostrMcpClient } from '../src/services/nostr-mcp.ts';
const log = (...a) => console.log(...a);

// Use ALL bootstrap relays for every connection — redundant delivery means
// the gift-wrap reaches the server even if its announcement was seen elsewhere,
// and our response subscription is established on more relays.
const RELAYS = ['wss://relay.damus.io', 'wss://relay.primal.net', 'wss://nos.lol'];

const servers = await discoverServers(RELAYS, 12000);
log(`discovered ${servers.length}\n`);

// Production-looking servers (real domain, has an about/description).
const ranked = servers
  .filter(s => /https?:\/\/(?!localhost|127)/.test(s.website || '') && (s.about || '').length > 15)
  .slice(0, 12);

let connectedAny = null;
for (const s of ranked) {
  log(`>>> ${s.name}  ${s.website}`);
  // retry once — some servers cold-start
  let ok = false;
  for (let attempt = 1; attempt <= 2 && !ok; attempt++) {
    const cfg = { id: `s_${s.pubkey.slice(0,8)}_${attempt}`, name: s.name, serverPubkey: s.pubkey, relayUrls: RELAYS, enabled: false };
    try {
      const conn = await nostrMcpClient.connect(cfg);
      if (conn.connected && conn.tools.length) {
        log(`    ✅ attempt ${attempt} — ${conn.tools.length} tools: ${conn.tools.map(t=>t.name).join(', ')}`);
        if (!connectedAny) connectedAny = { cfg, conn };
        ok = true;
      } else {
        log(`    · attempt ${attempt}: ${conn.connected ? 'no tools' : (conn.error||'').slice(0,70)}`);
      }
    } catch (e) { log(`    · attempt ${attempt}: ${(e.message||'').slice(0,70)}`); }
    nostrMcpClient.disconnect(cfg.id);
  }
  if (!ok) log(`    ✗ gave up`);
}
log('\nscan complete.');
process.exit(0);
