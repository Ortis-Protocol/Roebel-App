# Thinking orbs (vendored)

React Native port of "Thinking orbs" by Jakub Antalik, MIT (see LICENSE).

- Home: https://libraries.dev/orbs
- Source: https://github.com/Jakubantalik/Libraries.dev
  - this folder: `packages/thinking-orbs/ports/react-native/thinking-orbs-native/src`
  - `core/`: the engine the port draws from, `packages/thinking-orbs/src` (`engine/`, `presets.ts`, `types.ts`)
- Commit: 9194b0e215390773abbc753da506b35a081ad501

Local changes: the port imports the engine from `./core/engine` instead of the npm package
`thinking-orbs/engine`, and `ThinkingOrb.tsx` starts with `'use no memo';` so the React Compiler
leaves it alone. `core/types.ts` declares `GravityOptions` itself, because the web-only
`gravity.ts` (pointer effect) is not copied.

Needs React Native Skia, which store builds before 3.10.0 do not contain: import it only by a
lazy `require` behind `skiaAvailable()` (lib/card-design/skia-available.ts), never statically.
