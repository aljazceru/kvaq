// Scan candidates for ones that (a) connect and (b) list tools, fast.
import { discoverServers, nostrMcpClient } from '../src/services/nostr-mcp.ts';
const log = (...a) => console.log(...a);

const servers = await discoverServers(undefined, 9000);
log(`discovered ${servers.length}\n`);

// Prefer named servers with a non-localhost website.
const ranked = servers.filter(s => s.website && !s.website.includes('localhost')).slice(0, 20);

let best = null;
for (const s of ranked) {
  const cfg = { id: `s_${s.pubkey.slice(0,8)}`, name: s.name, serverPubkey: s.pubkey, relayUrls: [s.relayUrl], enabled: false };
  try {
    const conn = await nostrMcpClient.connect(cfg);
    if (conn.connected && conn.tools.length) {
      const names = conn.tools.map(t => t.name).join(', ');
      log(`✅ ${s.name} [${s.website}] — ${conn.tools.length} tools: ${names}`);
      if (!best) best = { cfg, conn };
    } else {
      log(`✗ ${s.name}: ${conn.connected ? 'no tools' : conn.error}`);
    }
  } catch (e) { log(`✗ ${s.name}: ${e.message}`); }
  nostrMcpClient.disconnect(cfg.id);
}

if (best) {
  log('\n=== trying a quick tool call on', best.conn.serverInfo?.name || best.cfg.name, '===');
  const t = best.conn.tools.find(x => /ping|health|status|version|list/i.test(x.name)) || best.conn.tools[0];
  log('tool:', t.name);
  try {
    const out = await nostrMcpClient.callTool(best.cfg, t.name, {});
    log('RESULT:', out.slice(0, 500));
  } catch (e) { log('call failed:', e.message); }
  nostrMcpClient.disconnect(best.cfg.id);
}
process.exit(0);
