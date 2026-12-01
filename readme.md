![Alpine.js](https://img.shields.io/badge/Alpine.js-8BC0D0?style=flat&logo=alpinedotjs&logoColor=black) ![Astro](https://img.shields.io/badge/Astro-FF5D01?style=flat&logo=astro&logoColor=white) ![Bun](https://img.shields.io/badge/Bun-000000?style=flat&logo=bun&logoColor=white) ![Conventional Commits](https://img.shields.io/badge/Conventional_Commits-FE5196?style=flat&logo=conventionalcommits&logoColor=white)

# Nice Maps

Interactive world maps that are nice to use.

### [nicemaps.pages.dev](https://nicemaps.pages.dev)

## Stack

- **Astro 7**: static output, client-side routing via `<ClientRouter />`
- **Alpine.js**: map settings state and controls
- **MapLibre**: map interface
- **Leaflet**: GeoJSON rendering, no tile layer
- **Bun**: package manager and script runner
- **SCSS**: breakpoint mixins and Foundation-type base styles

## Quickstart

```bash
bun install        # requires node 24+
bun run dev        # local development on http://localhost:14800
bun run build      # outputs to ./dist
bun run preview    # preview the ./dist build locally
bun run check      # type check .astro and .ts files
```

_(Use `bun run build` rather than `bun build`, which invokes bun's own bundler instead of the script)_

## How the map works

- `public/countries.json` is a GeoJSON `FeatureCollection` of country polygons, fetched at runtime
- `src/lib/map.ts` wraps Leaflet: creates the map, loads the GeoJSON, and builds the per-country style from the current settings
- `src/entrypoint.ts` registers the `politicalMap` Alpine component. It owns the settings state, creates the map on `init()`, and restyles the layer when a setting changes. Leaflet objects are kept out of Alpine's reactive scope
- `src/components/Map.astro` is the map container, `src/components/MapControls.astro` is the settings panel. Both sit inside the `x-data="politicalMap"` scope in `src/pages/index.astro`
- Control labels and theme options live in `src/content/home.toon`

## Directory structure

```
/
├── public/
│   ├── _headers          # Cloudflare Pages security headers + CSP
│   ├── countries.json    # World country polygons (GeoJSON)
│   ├── favicon.ico
│   ├── fonts/            # Selfhosted webfonts
│   └── robots.txt
│
├── src/
│   ├── assets/           # Fonts and images processed by Vite / Astro
│   ├── components/
│   │   ├── Footer.astro
│   │   ├── Header.astro
│   │   ├── Map.astro
│   │   ├── MapControls.astro
│   │   ├── Nav.astro
│   │   └── SEO.astro
│   ├── content/          # TOON content files (global, home, 404)
│   ├── layouts/
│   │   └── BaseLayout.astro  # Root HTML shell, `fullscreen` prop drops the footer
│   ├── lib/
│   │   ├── content.ts    # loadGlobal() and loadPage() helpers
│   │   └── map.ts        # Leaflet helpers
│   ├── pages/
│   │   ├── index.astro
│   │   └── 404.astro
│   ├── styles/           # global.scss entry point and partials
│   └── entrypoint.ts     # Alpine.js component registrations
│
├── astro.config.mjs
├── tsconfig.json
└── package.json
```

## Content

Page content lives in `src/content/` as [TOON](https://toonformat.dev) files with a `meta`, `options`, `content` structure. `src/content/global.toon` holds the site name, description, URL, and title postfix. See the astro-starter readme for the full content and SEO conventions.

## Configuration

- Set `site` in `astro.config.mjs` and `url` in `src/content/global.toon` to the production domain
- Update the `Sitemap:` entry in `public/robots.txt` to match
- The dev server port is set in `astro.config.mjs` (`server.port`)

## Commit messages

Commits must use a conventional prefix, `.githooks/` rejects anything else.

Allowed types: `feat`, `fix`, `hotfix`, `refactor`, `style`, `chore`, `cleanup`, `perf`, `test`, `docs`, `content`

## Deployment

Static host (Cloudflare Pages, Netlify, GitHub Pages, etc.)

- Build command: `bun run build`
- Output directory: `dist`
- Node version: **24** or higher
