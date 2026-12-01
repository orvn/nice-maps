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
import type { GeoJSON, Map as LeafletMap } from 'leaflet';
import { addCountries, countryStyle, createMap, loadCountries } from './lib/map';
import type { ColorTheme } from './lib/map';

export default (Alpine: Alpine) => {
  Alpine.data('politicalMap', () => {
    // Leaflet objects live outside the reactive scope, proxying them is slow and breaks internals
    let map: LeafletMap | undefined;
    let layer: GeoJSON | undefined;

    return {
      colorTheme: 'rainbow' as ColorTheme,
      showBorders: true,
      borderWidth: 1,
      oceanColor: '#aadaff',

      async init() {
        map = createMap(this.$refs.map);
        layer = addCountries(map, await loadCountries(), this);

        const restyle = () => layer?.setStyle(countryStyle(this));
        this.$watch('colorTheme', restyle);
        this.$watch('showBorders', restyle);
        this.$watch('borderWidth', restyle);
      },

      destroy() {
        map?.remove();
      },
    };
  });
};
