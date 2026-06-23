# Kvaq — Product Showcase (scene clips for post-production)

Historical post-production notes for three clean, caption-free Pixel 9a screen
captures. The generated `.mp4` files are intentionally ignored and are not part
of the source release.

| Clip | File | Dur | What it shows |
|---|---|---|---|
| **Scene 1** | `scene1-on-device-llm.mp4` | 30s | Fresh chat → "Write a haiku about privacy" → on-device **Llama 3.2 1B** answers. Fully local. The empty-chat tagline "All inference runs on your device. Nothing leaves this phone." is visible. |
| **Scene 2** | `scene2-nostr-mcp.mp4` | 11s | Settings → **Nostr MCP Servers (ContextVM)**. Slow scroll revealing the "end-to-end encrypted via NIP-44" subtitle and a connected server (`KvaqDemo`, 2 tools). |
| **Scene 3** | `scene3-bitcoin-tool.mp4` | 43s | The hero. "What is the current price of Bitcoin?" → on-device **Qwen3 4B** calls the `bitcoin_price` tool over Nostr → answers **"The current price of Bitcoin is $63,995 USD."** Badge shows `bitcoin_price · Nostr MCP (Bitcoin Market Price)`. Dead "thinking" air is cut (send → answer). |

The unedited full-length captures are local artifacts, not repository source
files.

## Suggested side titles (you add these around the video)

- **Scene 1:** `Runs a real LLM on your phone.` / `100% private · no cloud`
- **Scene 2:** `Tool servers over Nostr.` / `End-to-end encrypted (NIP-44)`
- **Scene 3:** `Local brain, live tools.` / `On-device model → Nostr tool call → answer`
- **Closer:** `Kvaq — Private AI on your phone. Local models + Nostr tools.`

## Voiceover (≈75s total, read aloud)
1. "Kvaq runs a real large language model entirely on your phone — your words never leave the device."
2. "Connect to tool servers over Nostr, the decentralized protocol. Every request is end-to-end encrypted."
3. "Watch this — the model on your phone reaches out to a Nostr tool for live data, and answers. Local intelligence, decentralized tools."

## Notes for the editor
- **Two models appear**: Scene 1 uses Llama 3.2 1B (fast, snappy); Scene 3 uses
  Qwen3 4B (the only model that reliably emits the exact tool-call format). If
  you want to call out the switch, the script above accommodates it; otherwise
  the cuts hide it.
- **Scene 3 has a hard cut** in the middle (send → answer) where ~180s of
  on-device "thinking" was removed. Drop a "working…" / spinner / brand beat
  across the cut if you want it seamless.
- Scene 3 used a ContextVM-compatible Bitcoin price demo server named
  "Bitcoin Market Price". The public server announcement for the provided
  pubkey was visible during recording, but MCP `initialize` timed out across
  the relays tested, so this retake used the verified temporary demo gateway.
