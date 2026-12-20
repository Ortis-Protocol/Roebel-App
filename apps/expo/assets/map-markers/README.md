# Map icons

Illustrated pin icons in the miniature-model style, transparent, 36 pt (`@3x` = 108 px).
`large/` holds the same pictures at 216 px for lists and sheets.
`lib/map/marker-art.ts` maps each emoji to its file; an emoji without a file falls back to Twemoji.

New icon: run `apps/expo/scripts/gen-map-icons.mjs`, then add its line to `MARKER_ART` and `MARKER_ART_LARGE`.

A picture for one single place (instead of its category) goes through the web admin, Karten-Icons.
