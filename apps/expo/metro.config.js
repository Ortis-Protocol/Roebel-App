// Learn more https://docs.expo.io/guides/customizing-metro
const path = require("path");
const { getDefaultConfig } = require("expo/metro-config");
/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

// NOTE on the pnpm monorepo: getDefaultConfig() ALREADY auto-configures Metro for
// this workspace — its watchFolders include the root node_modules (.pnpm store,
// where react-native + every dep actually live) and each workspace package
// (incl. @ortis-protocol/miniapp-sdk). Do NOT override watchFolders — an earlier override
// either OOM'd (whole-repo crawl) or broke react-native resolution (dropped the
// root store). We only PRUNE the crawl below: the two Next.js mini apps under
// apps/mini-apps/* are workspace members (so getDefaultConfig watches them) but the
// Expo app never imports them, and crawling their source + node_modules bloated the
// bundler heap during `expo export --platform=all`. Excluding them keeps memory at
// the pre-mini-app baseline. The SDK still resolves (it's packages/miniapp-sdk).

// Inline requires (opt-in, EXPO_INLINE_REQUIRES=1): Metro turns each import
// into a require() at its first use, so a module is evaluated when code first
// touches it instead of all at once before the first screen. Expo's default is
// off. Enabled for the `preview` build profile and `update:preview` to measure
// start time before it reaches production; unset everywhere else.
if (process.env.EXPO_INLINE_REQUIRES === '1') {
  const baseTransformOptions = config.transformer.getTransformOptions;
  config.transformer.getTransformOptions = async (...args) => {
    const options = (await baseTransformOptions?.(...args)) ?? {};
    return {
      ...options,
      transform: { ...options.transform, inlineRequires: true },
    };
  };
}

// SVG transformer configuration
config.transformer.babelTransformerPath = require.resolve('react-native-svg-transformer');
config.resolver.assetExts = config.resolver.assetExts.filter((ext) => ext !== 'svg');
config.resolver.sourceExts = [...config.resolver.sourceExts, 'svg'];

// Add Node.js polyfills for React Native
config.resolver.extraNodeModules = {
  crypto: require.resolve('react-native-quick-crypto'),
  stream: require.resolve('stream-browserify'),
  buffer: require.resolve('buffer'),
  process: require.resolve('process/browser.js'),
  path: require.resolve('path-browserify'),
  os: require.resolve('os-browserify/browser'),
  http: require.resolve('http-browserify'),
  https: require.resolve('https-browserify'),
  url: require.resolve('url'),
  assert: require.resolve('assert'),
  util: require.resolve('util'),
  querystring: require.resolve('querystring'),
  events: require.resolve('events'),
  net: require.resolve('react-native-tcp-socket'),
  tls: require.resolve('react-native-tcp-socket'),
  ws: require.resolve('isomorphic-ws'),
};

// Ensure these globals are available
config.resolver.platforms = ['ios', 'android', 'native', 'web'];

// Block problematic server modules + the sibling Next.js mini apps (workspace
// members the Expo app never imports — pruned to keep the file map / heap small).
config.resolver.blockList = [
  /ws\/lib\/websocket-server\.js$/,
  /ws\/wrapper\.mjs$/,
  /[/\\]apps[/\\]mini-apps[/\\].*/,
];

// Custom resolver to exclude problematic modules from bundle
const OTA_OPTIONAL_NATIVE = ['@stripe/stripe-react-native'];

config.resolver.resolveRequest = (context, moduleName, platform) => {
  // Web: node's `crypto` must NOT resolve to react-native-quick-crypto — the
  // extraNodeModules alias above applies to every platform and quick-crypto's
  // import side effect requires the native QuickCrypto module (boot crash on
  // web). Route both names to the pure-JS implementation instead.
  if (
    platform === 'web' &&
    (moduleName === 'crypto' ||
      moduleName === 'react-native-quick-crypto' ||
      moduleName.startsWith('react-native-quick-crypto/'))
  ) {
    return context.resolveRequest(context, 'crypto-browserify', platform);
  }

  // App code draws @expo/vector-icons as SVG: the icon fonts failed to load after an OTA and left
  // buttons blank. The stand-in itself (its font fallback) and node_modules keep the real package.
  if (moduleName === '@expo/vector-icons' && !/node_modules|[\\/]components[\\/]icons[\\/]vector[\\/]/.test(context.originModulePath)) {
    return { type: 'sourceFile', filePath: path.join(__dirname, 'components/icons/vector/index.tsx') };
  }

  // Node-only worker pool in ox/tempo (reached through viem/chains). It is loaded with `import(id)`
  // behind a Node check and never runs on a phone; since Metro 0.88 the constant is folded and resolved.
  if (moduleName === 'node:worker_threads') {
    return { type: 'empty' };
  }

  // Exclude react-native-mmkv (all platforms)
  if (moduleName === 'react-native-mmkv' || moduleName.includes('react-native-mmkv')) {
    return { type: 'empty' };
  }

  // Exclude native-only modules on web
  if (platform === 'web') {
    const webExclude = [
      'react-native-tcp-socket',
      'react-native-quick-crypto',
      'react-native-aes-gcm-crypto',
      'react-native-passkey',
      '@rnmapbox/maps',
      '@coinbase/wallet-mobile-sdk',
      '@walletconnect/react-native-compat',
      'react-native-qrcode-svg',
      'expo-screen-orientation',
      'react-native-web-webview',
      'react-native-pager-view',
    ];
    if (webExclude.some(pkg => moduleName === pkg || moduleName.startsWith(pkg + '/'))) {
      return { type: 'empty' };
    }
  }

  // Native SDKs that are only loaded behind a runtime check (lib/stripe-native.ts).
  // An OTA export from a checkout that has not installed them yet still bundles:
  // the require resolves to an empty module, which the guard never reaches on
  // binaries without the native side. Real builds install the package and
  // resolve it normally.
  if (OTA_OPTIONAL_NATIVE.some((name) => moduleName === name || moduleName.startsWith(`${name}/`))) {
    try {
      return context.resolveRequest(context, moduleName, platform);
    } catch {
      return { type: 'empty' };
    }
  }

  try {
    return context.resolveRequest(context, moduleName, platform);
  } catch (err) {
    // Workspace packages written for Node ESM (packages/protocol) import siblings as `./x.js` while the
    // file is `x.ts`; Metro resolves the specifier literally. Only when that fails, and only for a relative
    // import from a workspace package's own source, retry extensionless (jest.resolver.js does the same).
    const origin = context.originModulePath || '';
    if (
      /^\.\.?\//.test(moduleName) && moduleName.endsWith('.js') &&
      /[\\/]packages[\\/][^\\/]+[\\/]src[\\/]/.test(origin) && !/node_modules/.test(origin)
    ) {
      return context.resolveRequest(context, moduleName.slice(0, -3), platform);
    }
    throw err;
  }
};

module.exports = config;
