# Border beam (vendored)

React Native port of "Border beam" by Jakub Antalik, MIT (see LICENSE).

- Home: https://libraries.dev/beam
- Source: https://github.com/Jakubantalik/Libraries.dev, `packages/border-beam/ports/react-native/border-beam-native/src`
- Commit: 9194b0e215390773abbc753da506b35a081ad501
- Upstream status: beta, verified on iOS only; Android untested.

Local changes:
- `'use no memo';` at the top of the component files, so the React Compiler leaves them alone.
- `padTo` (rotateShader.ts) is marked as a worklet. Upstream calls it unmarked from the UI thread in
  LineBeam and PulseBeam, which crashes the app.

Import it only through `components/chat/ComposerBeam.tsx`: the shader files throw on import when
a shader does not compile, and that wrapper catches it and shows the composer without a beam.

Needs React Native Skia, which store builds before 3.10.0 do not contain: import it only by a
lazy `require` behind `skiaAvailable()` (lib/card-design/skia-available.ts), never statically.
