const { withAndroidManifest } = require('expo/config-plugins');

/**
 * Ensures PokoBoy Android APK supports:
 * - LAN HTTP ROM QR downloads (`usesCleartextTraffic=true`)
 * - Direct dlopen of embedded libretro `.so` cores (`extractNativeLibs=true`)
 */
module.exports = function withPokoBoyAndroid(config) {
  return withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application?.[0];
    if (app && app.$) {
      app.$['android:usesCleartextTraffic'] = 'true';
      app.$['android:extractNativeLibs'] = 'true';
    }
    return cfg;
  });
};
