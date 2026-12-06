/**
 * Alpine.js entrypoint, runs before Alpine.start()
 *
 * Register Alpine.data() components, Alpine.store() stores, and
 * Alpine.directive() custom directives here
 *
 * This is the officially supported pattern from @astrojs/alpinejs
 * https://docs.astro.build/en/guides/integrations-guide/alpinejs/
 * Without it, Alpine.data() registrations can race against DOM
 * processing, esp in Safari and during virtual navigation
 */

import type { Alpine } from 'alpinejs';
import cfg from './content/map-style.json';
import type { ColorTheme, PoliticalMap } from './lib/map';

export default (Alpine: Alpine) => {
  Alpine.data('politicalMap', () => {
    // MapLibre objects live outside the reactive scope, proxying them is slow and breaks internals
    let map: PoliticalMap | undefined;
    let gone = false;

    return {
      colorTheme: cfg.defaults.colorTheme as ColorTheme,
      showBorders: cfg.defaults.showBorders,
      borderWidth: cfg.defaults.borderWidth,
      oceanColor: cfg.defaults.oceanColor,
      globe: cfg.defaults.globe,

      async init() {
        // MapLibre is only fetched on pages that render the map
        const { createPoliticalMap } = await import('./lib/map');
        if (gone) return;
        map = createPoliticalMap(this.$refs.map, this);
        this.$watch('colorTheme', () => map?.setTheme());
        this.$watch('showBorders', () => map?.setBorders());
        this.$watch('borderWidth', () => map?.setBorders());
        this.$watch('oceanColor', () => map?.setOcean());
        this.$watch('globe', () => map?.setGlobe());
      },

      destroy() {
        gone = true;
        map?.remove();
      },
    };
  });
};
