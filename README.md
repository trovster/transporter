![Transporter: Get every car on board.](public/assets/img/og-image.jpg)

# Transporter

> **Get every car on board.**

[![Play Transporter](play-the-game.svg)](https://transporter.games.trovster.com)
<br>
[Find out more](https://games.trovster.com/transporter/)

Load cars onto a two-deck 3D car transporter, then send it on its way. Raise, lower and tilt the hydraulic decks, wave each car up the ramps, and fit the whole load under the height limit. There are 18 jobs in four shifts, and each finished job opens the next.

A job can be sent once every car is on board, the ramps are folded and the load is under the limit. That earns three stars, minus one for any bumps and one for using **Unload**.

Load the upper deck first: lower its back edge onto the bottom deck and the ramps lead up to it. Raise it again to make room underneath.

The last shift, **Overtime**, brings three new ideas:

- **Drop-offs:** the transporter arrives loaded and only the marked cars get off, last on first off. Backing off more cars than you need to costs a star.
- **A split deck:** the upper deck folds in the middle.
- **A headrack:** a longer transporter whose upper deck carries on over the cab, for seven or eight cars.

**Yard Rush** opens once job 1 is done. Cars keep arriving, faster and faster, and a transporter can leave with cars still waiting. It ends when a car arrives and every bay is taken, and your score is the number of cars shipped.

## Controls

| | Touch and mouse | Keyboard |
| --- | --- | --- |
| Select a car | Tap it, or its picture | Tab |
| Come on / Back | Hold the buttons | Hold ↑ / ↓ |
| Lever 1: upper deck, front | Hold the lever's up or down button | Q / A |
| Lever 2: upper deck, rear | Hold the lever's up or down button | W / S |
| Lever 3: lower deck, rear | Hold the lever's up or down button | E / D |
| Lever 4: tail ramps | Hold the lever's up or down button | R / F |
| Lever 5: the fold in a split deck, or the nose of a headrack | Hold the lever's up or down button | T / G |
| Unload / Send | Buttons | U / Enter |
| Side view | Button | V |
| Pause / Mute | Buttons | P or Escape / M |

Drag to look around and pinch or scroll to zoom. Progress and the sound setting are saved in the browser.

## Development

Use Node 24 (`.nvmrc`). Run `npm ci`, then `npm run dev`. The dev server also listens on your network, so you can open its **Network** address on an iPad. Add `?job=5` to the address to jump straight to job 5, open or not, or `?job=rush` for Yard Rush.

To open every job and Yard Rush, add `?unlock`. Leave it out and the locks are back. Jobs you finish are still saved, so your stars count as usual.

- `npm test` checks the loading rules, the controls and saved progress, and replays a recorded solution for every job. If a change to the decks or the cars makes a job impossible, its test fails.
- `npm run build` type-checks and builds into `dist/`. `npm run preview` serves that build.
- `npm run artwork` regenerates the logo, icons and social card. See `docs/artwork.md`.

The puzzle runs in side view in `src/sim/`, in metres and with no three.js. `src/game/` draws it: the cars and decks are built from the same shapes the sim collides, so what you see is what fits. The jobs are in `src/sim/Jobs.ts`, the transporters in `src/sim/Rig.ts` and Yard Rush in `src/sim/Rush.ts`.

## GitHub Pages

A push to `main` tests, builds and deploys the game through `.github/workflows/pages.yml`. Set the repository's Pages source to **GitHub Actions**. The workflow supplies the site's address; for a manual build at another address:

```sh
VITE_SITE_URL=https://example.com/transporter/ npm run build -- --base=/transporter/
```

The build also emits `sw.js`, which caches the whole game so it runs offline after the first visit (https or localhost only).
