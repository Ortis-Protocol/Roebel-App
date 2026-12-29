// https://docs.expo.dev/guides/using-eslint/
const { defineConfig, globalIgnores } = require('eslint/config');
const expoConfig = require("eslint-config-expo/flat");

module.exports = defineConfig([
  // vendor/*: third-party source copied in as is (see each folder's SOURCE.md).
  // Has to stand alone: next to `rules`, `ignores` only limits those rules.
  globalIgnores(["dist/*", "vendor/*"]),
  expoConfig,
  {
    rules: {
      // React Native text is not rendered as HTML, so quotes do not need
      // entity escaping inside <Text> components.
      "react/no-unescaped-entities": "off",
      // React Compiler rules: hundreds of older findings. Warnings until they are
      // worked off, so that new errors of every other kind still fail CI.
      "react-hooks/refs": "warn",
      "react-hooks/immutability": "warn",
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/static-components": "warn",
      "react-hooks/preserve-manual-memoization": "warn",
      "react-hooks/purity": "warn",
    },
  },
  {
    // Deno code: imports are URLs and npm: specifiers that Node cannot resolve.
    files: ["supabase/functions/**"],
    rules: { "import/no-unresolved": "off" },
  },
  {
    files: ["**/__tests__/**"],
    rules: { "react/display-name": "off" },
  },
]);
