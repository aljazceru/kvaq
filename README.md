# Kvaq

On-device AI chat for Android, built on **[QVAC](https://qvac.tether.io)**.

Kvaq is a port of [kvak](https://github.com/aljazceru/kvak) onto the QVAC SDK:
all inference — LLM chat, embeddings, RAG, speech recognition — runs through
`@qvac/sdk`, which executes inside an embedded Bare runtime worker via
`react-native-bare-kit`. No hand-rolled JNI bridges; models load from the QVAC
registry.

> Research / hackathon build. Android-only for now.

## Architecture

```
Expo / React-Native (Hermes)  ──RPC──▶  react-native-bare-kit Worklet
  • screens, state, MCP, Nostr             • @qvac/* addons (llamacpp, whisper, …)
  • qvacService (this app's native.ts)     • worker.mobile.bundle.js
```

`src/services/native.ts` exposes the `Llama` / `Whisper` / `Speech` surface the
app expects and implements it on the QVAC SDK, emitting the same
`DeviceEventEmitter` events the UI subscribes to.

## Status — what works (verified on a Pixel 9a)

- ✅ Boot + QVAC worker init (`react-native-bare-kit` → `@qvac/sdk`)
- ✅ Model download + load from the QVAC registry (LLM, Whisper, embeddings)
  with **real download progress** (bytes + %)
- ✅ Streaming chat (`completion` → `tokenStream` → UI), with tool-calling path
- ✅ Persistence: conversations + auto-restore of the last model on restart
- ✅ **TTS** — `expo-speech` (Android platform engine). Tap “Listen” on a reply.
- ✅ **Embeddings + RAG** — `@qvac/sdk` `ragIngest`/`ragSearch`. Document Library
  ingests; chat with RAG on retrieves and injects context.
- ✅ **STT** — `expo-audio` mic capture → QVAC `transcribe`. Tap the mic, speak,
  tap again; the transcript drops into the input.

## Features and where they run

| Feature | Implementation |
|---|---|
| LLM chat / streaming | QVAC `completion`/`unloadModel`/`cancel` |
| Embeddings + RAG | QVAC `embed`/`ragIngest`/`ragSearch` (workspace `kvaq`) |
| Speech-to-text | QVAC `transcribe` (Whisper) |
| Text-to-speech | `expo-speech` (platform engine; audio output, not inference) |
| Document picking | `expo-document-picker` (file I/O; QVAC has no document API) |
| MCP / Nostr tool-calling | ported pure-TS from kvak |

## Known limitations / follow-ups

- **PDF/EPUB text extraction** is not wired — document ingest supports plain
  text (paste + `.txt`/`.md` via the picker). PDF/EPUB extraction needs a
  renderer library (QVAC has no document API).
- TTS uses the platform engine rather than QVAC's ONNX TTS (which would need a
  large model download). This is audio output, not inference.

## Build & run (physical device, USB debugging)

```bash
npm install
npm install -D @react-native/metro-config @react-native-community/cli @react-native/metro-config
npx expo prebuild --platform android            # generates native project + QVAC worker bundle

# bundle JS into the APK (debug builds don't connect to Metro)
npx react-native bundle --platform android --dev false \
  --entry-file index.ts \
  --bundle-output android/app/src/main/assets/index.android.bundle \
  --assets-dest android/app/src/main/res/

cd android && ./gradlew :app:assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

The debug APK is ~480 MB (Bare runtime + addon `.so`).

## End-to-end smoke

`scripts/smoke-android.sh [device-serial]` — bundles, builds, installs, launches,
and asserts a QVAC worker boot + streamed completion on-device.

## License

MIT.
