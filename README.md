# Paperplane

A 3D paper pop-up book in the browser that turns a 4–5 day itinerary into
something you open, pull and turn. Every paper mechanism is a control: the
pull-tab shows plan B, the dial scrubs the time of day, the flap hides tips,
the pocket holds bookings, the ribbon jumps to today.

The engine never contains destination data: each trip is `trips/<slug>/trip.json`
+ `theme.json`. Full design brief: [docs/HANDOFF.md](docs/HANDOFF.md).

## Commands

| | |
|---|---|
| `npm run dev` | dev server at http://localhost:5173/paperplane/<slug>/ |
| `npm run validate` | check every trip against the schemas (+ AA contrast) |
| `npm run fill-geo <slug>` | `trip.draft.json` → `trip.json`: geocoding and travel legs |
| `npm test` | fold-mechanics unit tests |
| `npm run build` | validate + typecheck + production build with service worker |

Add `?now=2026-12-05T11:20` (destination time) to the URL to simulate a moment
during the trip.

## A new trip

Ask Claude Code: *"Usa trip-popup-generator: meta <città>, date <dal–al>, stile
<lento/intenso>, interessi <…>, base <hotel o zona>."* It writes the draft, runs
`fill-geo` and `validate`. Every push to `main` deploys to GitHub Pages:
`https://<user>.github.io/paperplane/<slug>/`.

## Layout

```
engine/   core (stage, time, store) · book (rig, art, layout) · popups (fold math,
          archetypes, rig) · mechanics (day spread, pocket) · services (weather)
          · ui (overlay, detail) · a11y (DOM mirror) · materials (paper)
trips/    one folder per trip
schema/   JSON Schemas, enforced at build
scripts/  validate, fill-geo, icons
```
