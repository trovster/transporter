# Transporter artwork

Transporter uses the tagline **Get every car on board.** and the brand background `#16202c` (the page, splash, theme colour and icon tiles).

The sources are three hand-written SVGs in `brand/`, with all text converted to outlines:

- `logo.svg`: the full lockup, a loaded transporter over the lettering, with the tagline.
- `logo-blank.svg`: the same without the tagline.
- `mark.svg`: the square app-icon mark.

Everything in `public/assets/` is generated from them and from the running game:

```sh
npm run dev          # in one terminal
npm run artwork      # in another (ARTWORK_URL=... or `node scripts/artwork.mjs URL` if the server is not on :5173)
```

It needs Chrome (or Playwright's headless Chromium; set `CHROME_BIN` to point elsewhere) and Python with Pillow (`pip install pillow`). `scripts/artwork.mjs` drives the browser and writes raw captures to `node_modules/.cache/artwork/`; `scripts/artwork.py` encodes them; `npm run startup` then draws the iOS launch images. Run it again after changing the SVGs, the models or the yard, because the social card is a live capture of the title scene.

## What it makes

- `public/assets/ui/logo.webp`: the title screen.
- `public/assets/ui/logo-blank.webp`: the loading screen (`#splash` in `index.html`), with a progress bar where the tagline goes. The numbers between the `/*bar*/` markers in `index.html` position that bar, and `scripts/artwork.py` rewrites them.
- `public/assets/ui/favicon-32.png`, `apple-touch-icon.png` (180 px), `icon-192.png` and `icon-512.png`: the mark on the brand background. Square and full-bleed: iOS and Android apply their own corner masks.
- `public/assets/img/og-image.jpg` (1200 × 630): the social card, a 2400 × 1260 capture shrunk for smooth edges.
- `public/assets/startup/`: launch images for every iPhone and iPad size. They are not committed; CI makes them before the build. The script prints the matching `<link>` tags, which are already in `index.html` (add new devices to both).

## Colour

Safety yellow (`#ffc21a`) means "you can move this". In the game it is only used for the rams, the lever knobs and the ramp edges, plus the hazard stripes on the gantry.

## Icons in the UI

Interface icons are [Hugeicons](https://hugeicons.com) (`@hugeicons/core-free-icons`, MIT). `src/game/icons.ts` renders their `[tag, attributes]` data to inline SVG strings. The car pictures in the car list are drawn from the sim's own side profiles, at one shared scale.
