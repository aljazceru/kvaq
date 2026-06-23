/**
 * Kvaq entry. Polyfills run before App loads (Hermes has no WebCrypto /
 * TextEncoder, which nostr-tools/@noble need at module-eval time).
 */
import 'react-native-get-random-values';
import './src/services/textencoding-polyfill';

import { registerRootComponent } from 'expo';

const App = require('./App').default;

registerRootComponent(App);
