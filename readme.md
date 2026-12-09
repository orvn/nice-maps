![Alpine.js](https://img.shields.io/badge/Alpine.js-8BC0D0?style=flat&logo=alpinedotjs&logoColor=black) ![Astro](https://img.shields.io/badge/Astro-FF5D01?style=flat&logo=astro&logoColor=white) ![Bun](https://img.shields.io/badge/Bun-000000?style=flat&logo=bun&logoColor=white) ![MapLibre](https://img.shields.io/badge/MapLibre-396CB2?style=flat&logo=maplibre&logoColor=white) ![Conventional Commits](https://img.shields.io/badge/Conventional_Commits-FE5196?style=flat&logo=conventionalcommits&logoColor=white)

# Nice Maps

An interactive world map that's just really nice to use.

Try it out at
## [nicemaps.pages.dev](https://nicemaps.pages.dev)

## Stack

- **Astro 7**: static site
- **Alpine.js**: interactivity
- **MapLibre GL JS**: WebGL rendering of a local source
- **Bun**: package manager
- **SCSS**: Foundation-type styles

## Local Development

```bash
bun install        # requires node 24+
bun run dev        # local development on http://localhost:14800
bun run build      # outputs to ./dist
bun run preview    # preview the ./dist build locally
bun run check      # type check .astro and .ts files
```


### Key files

- `src/entrypoint.ts` registers the `niceMaps` Alpine component from `src/lib/app.ts`, the one state machine behind every control
- `src/lib/map.ts` wraps MapLibre: the style (ocean, graticule, coast, country fills, lakes, rivers, borders, place dots and labels, compare arcs), the globe morph and the camera helpers
- `src/lib/dataset.ts`, `src/lib/lenses.ts`, `src/lib/geo.ts` decode the data, evaluate the lenses and filters, and do the spherical math
- `src/content/map-style.json` view limits, layer roles mapped to color tokens, fonts and the data path
- `src/content/home.toon` all copy, `src/content/dataset.toon` the figures, regions, blocs and the ISO code table
- `src/components/` one Astro component per panel, all inside the `x-data="niceMaps"` scope in `src/pages/index.astro`

### Map data

The base map is one TopoJSON, `public/world-10m.json`, decoded in the browser:

- countries from [world-atlas](https://github.com/topojson/world-atlas) at 1:10m
- lakes, rivers and populated places from [Natural Earth](https://www.naturalearthdata.com) 1:10m, each carrying the zoom it should appear at

Hills come from Natural Earth's 1:50m shaded relief, cut into `public/relief/` as Web Mercator tiles that hold the relief tone as elevation. A `color-relief` layer tints shadows and lit slopes with our tokens at runtime, so the tiles stay small and the colors stay in CSS.

Labels use SDF glyphs cut from Geist, served from `public/fonts/glyphs/`. All of it is generated:

```bash
bun run build:world    # fetch the sources, simplify each layer, write public/world-10m.json
bun run build:glyphs   # cut glyph ranges for every character the place names use
bun run build:relief   # cut hill shading tiles from Natural Earth's shaded relief
bun run build:colors   # assign palette indexes so no two neighbors share a color
```

Sources are cached in `node_modules/.cache/nice-maps`.

## Commit messages

Commits must use a conventional prefix, `.githooks/` rejects anything else.

Allowed types: `feat`, `fix`, `hotfix`, `refactor`, `style`, `chore`, `cleanup`, `perf`, `test`, `docs`, `content`

## Deployment

Static host (Cloudflare Pages, Netlify, GitHub Pages, etc.)

- Build command: `bun run build`
- Output directory: `dist`
- Node version: **24** or higher
