# Kvaq

Kvaq is an Android on-device AI chat app built with Expo, React Native, and
the QVAC SDK.

The app routes LLM chat, embeddings, RAG, and speech recognition through
`@qvac/sdk`, which runs inside an embedded Bare runtime worker through
`react-native-bare-kit`. Platform I/O that QVAC does not provide, such as
document picking, microphone capture, and text-to-speech output, uses Expo or
React Native modules.

This repository is source-ready for Android development. It is not a Play Store
release package and it does not ship production signing credentials.

## Status

Verified locally:

- TypeScript check: `npm run typecheck`
- Unit smoke: `npm test`
- Expo project check: `npm run doctor`
- Android debug APK build: `npm run android:debug`

Verified previously on a Pixel 9a:

- QVAC worker boot through `react-native-bare-kit`
- Model download and load from the QVAC registry
- Streaming chat
- Conversation persistence and last-model restore
- Platform TTS through `expo-speech`
- QVAC embeddings and RAG
- QVAC Whisper transcription with `expo-audio` capture

## Requirements

- Node.js 22.13 or newer
- npm 11 or newer
- Android SDK 36 and NDK 29
- A physical Android device for realistic QVAC inference testing
- Optional: Bun, only for the demo MCP stdio server

Expo SDK 56 targets React Native 0.85 and React 19.2.3, so dependency changes
should stay within that SDK family unless the native project is regenerated and
verified.

The native Android project is intentionally checked in. Expo Doctor's
`appConfigFieldsNotSyncedCheck` is disabled because this repository is not using
a pure Continuous Native Generation workflow; changes to `app.json` that affect
native configuration must be applied to `android/` intentionally and verified.


## Features

| Feature | Implementation |
|---|---|
| LLM chat and streaming | QVAC `completion`, `cancel`, `unloadModel` |
| Embeddings and RAG | QVAC `embed`, `ragIngest`, `ragSearch` |
| Speech-to-text | QVAC `transcribe` |
| Text-to-speech | `expo-speech` platform output |
| Document picking | `expo-document-picker` and `expo-file-system` |
| HTTP MCP tool calling | Pure TypeScript JSON-RPC client |
| Nostr MCP tool calling | Pure TypeScript Nostr/NIP-44 client |

## Known Limitations

- Android is the only supported platform in this repository.
- PDF and EPUB extraction are not implemented. Document ingest supports pasted
  text and plain text/Markdown files.
- TTS uses the platform engine, not a QVAC ONNX TTS model.
- The optional demo MCP server is a stdio server. Exposing it over Nostr
  requires an external ContextVM/Nostr gateway.

## Demo MCP Server

The optional demo stdio server exposes `bitcoin_price` and `kvaq_status` tools.

```bash
npm install
npm run demo:mcp
```

See [demo-server/README.md](demo-server/README.md) for details.

## License

MIT. See [LICENSE](LICENSE).
