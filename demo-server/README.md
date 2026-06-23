# Kvaq Demo MCP Server

This optional demo exposes two MCP tools over stdio:

- `bitcoin_price()` fetches live BTC/USD from CoinGecko with a short cache.
- `kvaq_status()` returns deterministic Kvaq demo status data.

The server is useful for local tool-calling tests and for demos where you want
fast, predictable tools.

## Run

Install project dependencies first:

```bash
npm install
```

Then run the stdio server with Bun:

```bash
npm run demo:mcp
```

## Expose Over Nostr

This repository does not include a Nostr gateway implementation. To expose this
stdio server over Nostr, run a ContextVM-compatible gateway in the gateway
project and point its stdio command at:

```bash
bun /path/to/kvaq/demo-server/kvaq-demo-server.ts
```

Use the gateway's generated server public key and relay list in Kvaq:

Settings -> Nostr MCP Servers -> Add & Connect.

## Files

- `kvaq-demo-server.ts` is the stdio MCP tool server.
