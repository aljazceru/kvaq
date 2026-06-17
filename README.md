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
- ✅ Streaming chat (`completion` → `tokenStream` → UI), with tool-calling path
- ✅ Persistence: conversations + auto-restore of the last model on restart
- ✅ Whisper auto-load (on-device STT model)
- ✅ Settings / model picker / conversation list navigation

## Known limitations / follow-ups

- **Live-mic STT** (Whisper streaming from the microphone) is stubbed — `transcribe`
  over an audio file works; wiring real-time capture is a follow-up.
- **Document ingest / RAG** uses `expo-document-picker` for plain text; PDF/EPUB
  extraction is not yet wired (QVAC has no document API; it stays RN-native).
- **TTS** uses the platform engine (audio output I/O); QVAC ONNX TTS would need a
  large model download.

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
