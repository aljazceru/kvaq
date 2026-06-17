// Expo metro config for kvaq. Matches the QVAC sdk/e2e harness pattern.
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.resolver = config.resolver || {};
config.resolver.assetExts = Array.from(
  new Set([...(config.resolver.assetExts || []),
    'ogg', 'wma', 'aac', 'm4a', 'wav', 'mp3', 'txt', 'jsonl']),
);

module.exports = config;
