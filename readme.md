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

- `src/entrypoint.ts` registers the `politicalMap` Alpine component
- `public/countries.json` is a GeoJSON `FeatureCollection` of country polygons, fetched at runtime
- `src/content/map-style.json` view (center, zoom limits), settings, palette, and the fixed style values
- `src/lib/map.ts` wraps MapLibre: builds the map style (ocean background, coastline, country fill, country line), loads the GeoJSON, and exposes setters that update paint properties from the current settings
- `src/components/Map.astro` map container, `src/components/MapControls.astro` is the settings panel. Both sit inside the `x-data="politicalMap"` scope in `src/pages/index.astro`
- `src/content/` content in TOON format


## Commit messages

Commits must use a conventional prefix, `.githooks/` rejects anything else.

Allowed types: `feat`, `fix`, `hotfix`, `refactor`, `style`, `chore`, `cleanup`, `perf`, `test`, `docs`, `content`

## Deployment

Static host (Cloudflare Pages, Netlify, GitHub Pages, etc.)

- Build command: `bun run build`
- Output directory: `dist`
- Node version: **24** or higher
