# Voice glow (ported)

React Native Skia port of "Voice" by Jakub Antalik, MIT (see LICENSE). Upstream has React and
SwiftUI versions only.

- Home: https://libraries.dev/voice
- Source: https://github.com/Jakubantalik/Libraries.dev, `packages/voice-glow/ports/ios/VoiceGlowKit`
- Commit: 9194b0e215390773abbc753da506b35a081ad501

Ported: the `mobile` preset (glow at the bottom of a phone screen) in the `colorful` palette, light
and dark. Left out: the other presets and palettes, mood colours, frequency bands (expo-audio only
reports a level).

Differences: all layers and the band are drawn by one fragment shader without blur filters, because
blurs of this size are expensive on Android; the band's blur is computed from the distance to its
line. The sideways sweep while thinking is our own motion, not upstream's paid "processing" state.

Tuning: stronger breathing while silent and a stronger bloom in the light theme, so the glow shows
above the composer it lies behind.

Every function in `engine.ts` runs on the UI thread and must start with `'worklet'`
(checked by lib/chat/__tests__/voice-glow.test.ts). A missing one crashes the app.

Needs React Native Skia: import it only through `components/chat/VoiceGlow.tsx`, never statically.
