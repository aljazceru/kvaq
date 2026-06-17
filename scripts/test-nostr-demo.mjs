// Demo: connect to SkateSpots (contextvm ecosystem, reliably up with patience)
// and call its tools to get real data for the product video.
import { nostrMcpClient } from '../src/services/nostr-mcp.ts';
const log = (...a) => console.log(...a);
const RELAYS = ['wss://relay.damus.io', 'wss://relay.primal.net', 'wss://nos.lol'];

const SERVER = {
  id: 'skatespots',
  name: 'SkateSpots Data Server',
  // pubkey from the discovery scan
  serverPubkey: 'e3564bb877adb0c99a7e4973ccb22e516d7d9eca0027d0bd62a04174ed670530',
  relayUrls: RELAYS,
  enabled: false,
};

log('connecting to SkateSpots…');
const conn = await nostrMcpClient.connect(SERVER);
if (!conn.connected) { log('connect failed:', conn.error); process.exit(1); }
log(`connected — ${conn.tools.length} tools:`);
for (const t of conn.tools) log(`  • ${t.name} — ${(t.description||'').slice(0,80)}`);

// Inspect input schemas so we can craft valid args.
for (const t of conn.tools) {
  const req = (t.inputSchema?.required || []).join(',');
  const props = Object.keys(t.inputSchema?.properties || {});
  log(`    [${t.name}] required={${req}} props={${props.join(',')}}`);
}

log('\n--- get_community_stats ---');
try { log((await nostrMcpClient.callTool(SERVER, 'get_community_stats', {})).slice(0,500)); }
catch(e){ log('  err:', e.message); }

log('\n--- find_spots (empty args) ---');
try { log((await nostrMcpClient.callTool(SERVER, 'find_spots', {})).slice(0,500)); }
catch(e){ log('  err:', e.message); }

log('\n--- find_spots query ---');
try { log((await nostrMcpClient.callTool(SERVER, 'find_spots', { query: 'London', limit: 3 })).slice(0,500)); }
catch(e){ log('  err:', e.message); }

nostrMcpClient.disconnect(SERVER.id);
process.exit(0);
