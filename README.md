# whale·dot

A static site that shows where whales travel, drawn from open data. Built with Vite, TypeScript and d3, using [Bun](https://bun.sh) as package manager and script runner. It deploys to GitHub Pages from a GitHub Actions workflow.

## What is on the page

| Section | What it shows | Interaction |
| --- | --- | --- |
| The commuter (chapter 1) | The longest humpback that swam from the Antarctic to the tropics: a paper-cut whale rides its real route, with a km counter and the day and date | Scroll to it. Links in the chapter fly the globe to this whale, play a humpback, and jump to the ranked journeys and the calendar |
| Migration paths | A slowly turning globe with one line per tagged whale | Drag to turn it (a flick keeps coasting), double-click anywhere to zoom in there, use the +, − and Reset buttons or the keyboard (arrows, + and −, 0). Rest the pointer on a line: the globe turns and zooms to that whale, the track draws itself from the first day to the last, and that species' call plays (if sound is on) |
| The journey in numbers | Headline totals and an arc chart of the 14 longest journeys | Numbers count up and arcs draw in when scrolled into view |
| How the tags split | A 10 by 10 dot grid and two bars: humpback share of whales and of distance | Animates once on load. Hover a bar to flip to the other measure |
| When tags were reporting | Calendar dot grid, one dot per day, sized by whales tracked and coloured by speed | Hover a dot for its day. Species buttons show one block at a time |
| Where whales are seen | Dot-matrix world map of OBIS record counts for seven species: humpback, sperm, blue, fin, orca, gray and right whale | Hover a dot for its patch, record count and share, and to hear that species |

One palette runs through the site: black ground and a purple to pink to orange to pale yellow ramp, sampled from the reference images. Species are only colour coded on the globe and in the share chart. Elsewhere colour means a value.

## Run it

```sh
bun install
bun run dev      # local site
bun run build    # type-check and build into dist/
```

## Data

The site only loads small files from `public/data/` and `public/sounds/`. Scripts build them and the results are committed, so the deploy never calls an outside API.

| File | Script | Source | License kept |
| --- | --- | --- | --- |
| `tracks.json` | `scripts/fetch-tracks.mjs` | Satellite tag fixes from GBIF (SCAR RAATD humpbacks, Antarctic blue whale tags, BOEM sperm whale tags) | CC0 and CC BY records only |
| `density.json` | `scripts/fetch-density.mjs` | Record counts per grid cell from OBIS, seven species | Totals only, no individual records |
| `sounds.json`, `sounds/*.mp3` | `scripts/build-sounds.mjs` | Wikimedia Commons recordings (NOAA, US National Park Service, a PLOS ONE paper) and NOAA Fisheries clips | Public domain and CC BY |

Refresh with `bun run data` and `bun run sounds` (the sound script needs `ffmpeg`). Raw downloads are cached in `data/raw/`, which is git-ignored.

`tracks.json` feeds the globe, the summary numbers, the share chart and the calendar grid. Tracks are cleaned before publishing: fixes that imply a speed above 20 km/h are dropped, positions are thinned to one per day, and tags with under 7 days of data are skipped.

Only humpback, sperm and blue whales have open satellite-tag data, so only they appear on the globe, in the numbers and in the calendar. The other four species appear on the presence map only.

Not used: Movebank (downloads need a login) and Happywhale (its GBIF records are CC BY-NC).

## Sound

Sound is off until the visitor turns it on. All clips live in one continuous soundscape: each species' clip loops quietly from the moment sound is on, and hovering a line only changes how loud each loop is. Moving from one line to another therefore never restarts a clip. Clips are cut so the end blends into the start without a click.

Six species have a clip: humpback, sperm, blue, fin, orca and right whale. Gray whale has no open recording, so it stays silent and the page says so. The blue and fin clips are NOAA's sped-up versions, and the credits say so. Hovering a tracked line on the globe, or a dot on the presence map, plays the species' loop.

The sliders button next to the sound toggle opens a panel with:

- **Volume** for everything. It starts at 50%.
- **Follow hover:** only the species whose line is under the pointer is audible.
- **Mix:** every species plays at half level, and the hovered one comes forward.
- **A level for each species.**

The on/off choice is stored in `localStorage` under `whale-dot:sound`, and the mix settings under `whale-dot:sound-mix`. Browsers block audio until the first click on a page, and the page says so. Credits are listed on the page.

## Performance notes

- The globe projects fixes with a few dot products instead of d3 per point, tests hovers at most once per frame, and paints the sea and coastlines once per view into a cached canvas. Sharper 50 m coastlines load after the page is up and are used once the globe is zoomed and still.
- Dot charts cache their static layers after the intro and redraw only the dots that are hovered or shrinking back.
- Globe input has one fixed priority. Dragging always wins and cancels any follow. Before you have steered the globe, resting on a line flies to it. After you drag, zoom or click, hovering a line only highlights it in place (card and sound, no camera move), and clicking a line flies to it. Clicking empty ocean clears the highlight without moving the view.
- Dragging or zooming the globe stops its idle spin until Reset. Plain scrolling still scrolls the page; Ctrl or ⌘ plus scroll zooms. On touch screens, a vertical drag scrolls the page until the Explore button is on; then one finger drags the globe in any direction, two fingers pinch to zoom, and Done gives scrolling back.
- Animations respect `prefers-reduced-motion`.
- The loading whale (`src/cutout.ts`) is drawn in SVG and shown only while the data files download. The same paper whale rides the route in chapter 1.
- Production bundle: about 61 KB of JavaScript and 3 KB of CSS, gzipped, plus the lazy 179 KB land outline.

## Deploy

`.github/workflows/pages.yml` builds with Bun and deploys `dist/` to GitHub Pages on every push to `main`. In the repository settings, set Pages to deploy from **GitHub Actions**.
