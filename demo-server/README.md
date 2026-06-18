# Kvaq Demo MCP Server (Nostr)

A self-hosted ContextVM MCP server for reliable product demos — exposes two
fast tools over Nostr (gift-wrap + NIP-44) so the on-device model can call them:

- **`bitcoin_price()`** — live BTC/USD from CoinGecko (60s cache)
- **`kvaq_status()`** — deterministic build/community stats

Why this exists: the public ContextVM ecosystem (SkateSpots, Earthly, WaveFunc…)
is mostly cold-starting/offline at any given moment. For a demo video you want a
server that is **always up and fast**, which means running your own.

## Run it

From the `contextvm-sdk` checkout (it needs the SDK + bun):

```bash
cd /path/to/contextvm-sdk
# generate a fixed key once (reused across runs so the pubkey is stable)
bun -e "const {generateSecretKey}=require('nostr-tools');\
 const sk=generateSecretKey();\
 require('fs').writeFileSync('demo/.gateway-key',\
 Array.from(sk,x=>x.toString(16).padStart(2,'0')).join(''))"

GATEWAY_PRIVATE_KEY=$(cat demo/.gateway-key) bun demo/kvaq-demo-gateway.ts
# → prints "Kvaq Demo Gateway is UP" + the server pubkey
```

The pubkey is also written to `demo/.gateway-pubkey`. Keep the gateway running
in the background for the demo.

## Add it in the app

Settings → Nostr MCP Servers → enter name + the gateway pubkey + relay
`wss://relay.damus.io` → Add & Connect. It connects in ~4s and lists
`bitcoin_price, kvaq_status`.

## Connect from a host client (test)

```bash
cd kvaq/app
PK=$(cat ../../contextvm-sdk/demo/.gateway-pubkey)
node -e "
import { nostrMcpClient } from './src/services/nostr-mcp.ts';
const S={id:'v',name:'Kvaq Demo',serverPubkey:'$PK',relayUrls:['wss://relay.damus.io','wss://nos.lol'],enabled:false};
const c=await nostrMcpClient.connect(S);
console.log('tools:',c.tools.map(t=>t.name).join(','));
console.log('price:',await nostrMcpClient.callTool(S,'bitcoin_price',{}));
nostrMcpClient.disconnect(S.id); process.exit(0);
" --input-type=module
```

## Files
- `kvaq-demo-server.ts` — stdio MCP tool server (the actual tools)
- `kvaq-demo-gateway.ts` — bridges the stdio server to Nostr via `NostrMCPGateway`

## Known limitation
The on-device Qwen 4B/600M does not *reliably* self-emit the `[TOOL: name]`
format for natural questions ("what's the price of bitcoin?"). It works with an
explicit instruction ("use the bitcoin_price tool to…"). Improving the tool
prompt or adding native MCP tool-calling in the QVAC completion path would make
auto-invocation reliable.
