#!/usr/bin/env bun
// Gateway: expose kvaq-demo-server (stdio) over Nostr with a FIXED server key.
// The device connects to this server's pubkey → model can call bitcoin_price /
// kvaq_status. Prints the server pubkey to add in the app.
//
// Run: bun demo/kvaq-demo-gateway.ts
// Env: GATEWAY_PRIVATE_KEY (hex, fixed) — generate once, reuse.
import { NostrMCPGateway } from '../src/gateway/index.js';
import { PrivateKeySigner } from '../src/signer/private-key-signer.js';
import { ApplesauceRelayPool } from '../src/relay/applesauce-relay-pool.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { generateSecretKey } from 'nostr-tools';

const RELAYS = ['wss://relay.damus.io', 'wss://nos.lol'];
const toHex = (b: Uint8Array) => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
const gatewayPrivateKey = process.env.GATEWAY_PRIVATE_KEY || toHex(generateSecretKey());

const mcpClientTransport = new StdioClientTransport({
  command: 'bun',
  args: ['demo/kvaq-demo-server.ts'],
});

const signer = new PrivateKeySigner(gatewayPrivateKey);
const relayHandler = new ApplesauceRelayPool(RELAYS);

const gateway = new NostrMCPGateway({
  mcpClientTransport,
  nostrTransportOptions: {
    signer,
    relayHandler,
    isAnnouncedServer: true,
    serverInfo: {
      name: 'Bitcoin Market Price',
      website: 'https://qvac.tether.io',
      about: 'Live Bitcoin price in USD — demo MCP tool for the product video.',
    },
  },
});

process.on('SIGINT', async () => { await gateway.stop(); process.exit(0); });
process.on('SIGTERM', async () => { await gateway.stop(); process.exit(0); });

await gateway.start();
const pk = await signer.getPublicKey();
console.error('\n========================================');
console.error('Bitcoin Market Price gateway is UP');
console.error('Server pubkey (add this in the app):');
console.error('  ' + pk);
console.error('Relays: ' + RELAYS.join(', '));
console.error('========================================\n');
