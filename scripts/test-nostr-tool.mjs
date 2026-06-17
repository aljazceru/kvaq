// Prove a real successful tool call: ping (no args) + a tiny real patch review.
import { discoverServers, nostrMcpClient } from '../src/services/nostr-mcp.ts';
const log = (...a) => console.log(...a);

// Donny's NIP-34 code-review bot — proven reachable above.
const SERVER = {
  id: 'donny',
  name: 'nip34-code-review',
  serverPubkey: 'f7d546c6237383b9c4192542ebb53dedfc261613c649d54103d520f7a6a281da',
  relayUrls: ['wss://nos.lol'],
  enabled: false,
};

log('connecting…');
const conn = await nostrMcpClient.connect(SERVER);
if (!conn.connected) { log('connect failed:', conn.error); process.exit(1); }
log(`connected — ${conn.tools.length} tools\n`);

log('--- ping ---');
log((await nostrMcpClient.callTool(SERVER, 'ping', {})).slice(0, 400));

log('\n--- review_patch (tiny patch) ---');
const patch = `diff --git a/hello.py b/hello.py
new file mode 100644
index 0000000..ce83e26
--- /dev/null
+++ b/hello.py
@@ -0,0 +1,3 @@
+def greet(name):
+    # TODO: handle empty name
+    print("hello " + name)
`;
const out = await nostrMcpClient.callTool(SERVER, 'review_patch', { patch });
log(out.slice(0, 1200));

nostrMcpClient.disconnect(SERVER.id);
process.exit(0);
