# Kvaq — Product Showcase Video Script

**Length:** ~75–90 seconds (final cut)
**Format:** on-device screen capture, captions burned in (no audio). Add voiceover by reading the V/O lines.
**Core message:** Real AI that runs **100% on your phone** — and can still reach out to **decentralized Nostr tools** when it needs live data. Private by default, powerful when you want it.

---

## SCENE 1 — Private, on-device intelligence  (~20s)

**On screen:** Fresh chat. The tagline is visible at the top of the empty chat:
> *All inference runs on your device. Nothing leaves this phone.*

**Action:** User types and sends:
> *Write a haiku about privacy.*

**Result:** The on-device model (Qwen3 4B) writes a haiku. No network. No cloud.

**V/O:** *"Kvaq runs a real large language model entirely on your phone. Your words never leave the device — there is no server in the middle."*

**Caption:** `On-device LLM · 100% private · no cloud`

---

## SCENE 2 — A decentralized toolkit over Nostr  (~15s)

**On screen:** Settings → **Nostr MCP Servers (ContextVM)**. A server is connected, showing its tools.

**Action (optional beat):** Tap **🔍 Discover servers** → *"204 servers found"* scrolls by — the live ecosystem.

**V/O:** *"Connect to tool servers over Nostr — the decentralized protocol. Every request is end-to-end encrypted. Browse hundreds of community-run servers, or run your own."*

**Caption:** `Nostr MCP · end-to-end encrypted (NIP-44)`

---

## SCENE 3 — The money shot: local brain + live Nostr tools  (~30–40s)

**On screen:** Back in chat. Tools enabled.

**Action:** User types and sends:
> *What is the current price of Bitcoin?*

**Result:** The **on-device** model decides it needs live data, calls the `bitcoin_price` tool over Nostr, and answers:
> *Bitcoin is currently trading at $XX,XXX USD.*

**V/O:** *"Watch this. The model on your phone recognizes it needs fresh data, reaches out to a Nostr tool server, and answers — all without sending your conversation anywhere. Local intelligence, decentralized tools."*

**Caption:** `On-device model → encrypted Nostr tool call → live answer`

---

## SCENE 4 (bonus) — Your documents, searched locally  (~20s, if time permits)

**On screen:** Document Library (RAG). A doc is ingested.

**Action:** In chat with RAG on:
> *What is the gate code?*

**Result:** Model retrieves from the local doc and answers *"The gate code is ORANGE7."*

**V/O:** *"Even your documents stay local. Drop in notes, and the model searches them with on-device embeddings — semantic retrieval that never touches a server."*

**Caption:** `Local embeddings + RAG · documents never uploaded`

---

## Closing card  (~5s)

**Caption:** `Kvaq — Private AI. On your phone. Powered by Nostr tools.`

---

## Execution notes (operator)

- **Model:** Qwen3 4B loaded (hero model). Scene 1 uses a creative prompt so no tool fires.
- **Nostr server:** the self-hosted **Kvaq Demo Server** (`demo-server/`) — `bitcoin_price` + `kvaq_status`. Always up, ~4s connect, live CoinGecko data.
- **Record:** `adb shell screenrecord` per scene (180s cap), then `ffmpeg` concat + burn captions.
- **Reliability:** the improved tool prompt makes Scene 3 fire reliably (3/3 in testing). If the model doesn't call the tool, re-send — it's stochastic.
