/**
 * Kvaq entry. Polyfills run before App loads (Hermes has no WebCrypto /
 * TextEncoder, which nostr-tools/@noble need at module-eval time).
 */
import { NativeModules } from 'react-native';

// crypto.getRandomValues: use the RNGetRandomValues native module if linked,
// else a JS fallback so boot never fails.
(function setupCrypto() {
  const g: any = globalThis as any;
  g.crypto = g.crypto || {};
  if (typeof g.crypto.getRandomValues === 'function') return;
  const native = (NativeModules as any).RNGetRandomValues;
  const b64ToBytes = (b64: string, len: number) => {
    const bin = (typeof atob === 'function')
      ? atob(b64)
      : (globalThis as any).Buffer?.from(b64, 'base64').toString('binary') ?? '';
    const out = new Uint8Array(len);
    for (let i = 0; i < len; i++) out[i] = bin.charCodeAt(i) & 0xff;
    return out;
  };
  if (native && typeof native.getRandomBase64 === 'function') {
    g.crypto.getRandomValues = (arr: any) => {
      const bytes = b64ToBytes(native.getRandomBase64(arr.length), arr.length);
      for (let i = 0; i < arr.length; i++) arr[i] = bytes[i];
      return arr;
    };
  } else {
    // ponytail: insecure fallback only if the native TurboModule isn't linked.
    g.crypto.getRandomValues = (arr: any) => {
      for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256);
      return arr;
    };
  }
})();

import 'react-native-get-random-values';
import './src/services/textencoding-polyfill';

import { registerRootComponent } from 'expo';
import App from './App';

registerRootComponent(App);
