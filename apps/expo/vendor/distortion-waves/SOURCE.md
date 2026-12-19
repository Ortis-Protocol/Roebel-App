# Distortion waves (vendored)

React Native port of "Distortion waves" by Jakub Antalik, MIT (see LICENSE).

- Home: https://libraries.dev/waves
- Source: https://github.com/Jakubantalik/Libraries.dev, `packages/distortion-waves/ports/react-native/src`
- Commit: 9194b0e215390773abbc753da506b35a081ad501
- Not on npm yet, so the source is copied here.

Local change: `"use no memo";` at the top of `DistortionWave.tsx` and `live.tsx`, so the React
Compiler leaves them alone (they write refs during render).

Import it only through `components/chat/SubmissionWave.tsx`. `shader.ts` throws on import when
the shader does not compile; the wrapper catches that and shows the view without a wave.
