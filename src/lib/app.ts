import type { Alpine } from 'alpinejs';
import cfg from '../content/map-style.json';
import colors from '../content/greedy-colors.json';
import { cssColor } from './colors';
import { buildCountries, capitalOf, decorate, fetchRelief, fetchWorld, type Country, type CountryData, type Dataset } from './dataset';
import { fmtB, fmtPop, fmtRatio } from './format';
import {
  GDP_STEPS,
  POP_STEPS,
  YEAR0,
  YEAR1,
  YEARS,
  gdpAt,
  lensById,
  paintOf,
  passes,
  rankOf,
  type Filters,
  type LensId,
  type Swatches,
} from './lenses';
import type { PoliticalMap } from './map';
import { sparkline, type Series } from './sparkline';

const STORAGE = 'nicemaps:v1';
const PLAY_MS = 420;
const PLAYABLE: LensId[] = ['pop', 'gdp', 'gdppc'];

type Layout = 'rail' | 'chips' | 'dock';
type Group = 'lens' | 'region' | 'measures' | 'trade';
type Option = { value: string; label: string };

interface Copy {
  lenses: { id: LensId; label: string }[];
  top: { layouts: Option[] };
  filters: { energies: Option[]; any: string; selected: string; region_all: string };
  dossier: Record<string, string>;
  palette: Record<string, string> & { featured: string[] };
  no_data_value: string;
}

interface PaletteItem {
  type: string;
  label: string;
  hint: string;
  iso: string;
  run: () => void;
}

function restore() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE) || '{}') as { lens?: LensId; globe?: boolean; layout?: Layout };
  } catch {
    return {};
  }
}

export function registerNiceMaps(Alpine: Alpine) {
  Alpine.data('niceMaps', () => {
    // MapLibre objects and the country table live outside the reactive scope, proxying them
    // is slow and breaks MapLibre internals
    let map: PoliticalMap | undefined;
    let gone = false;
    let countries: Country[] = [];
    let byKey = new Map<string, Country>();
    let dataset: Dataset;
    let copy: Copy;
    let swatches: Swatches;
    let compareColors: string[] = [];
    let playTimer = 0;
    let observer: ResizeObserver | undefined;
    const saved = restore();

    return {
      ready: false,
      lens: saved.lens ?? ('political' as LensId),
      regionSel: [] as string[],
      popI: 0,
      gdpI: 0,
      energySel: [] as string[],
      partnerSel: [] as string[],
      year: YEAR1,
      globe: saved.globe ?? cfg.defaults.globe,
      layout: saved.layout ?? ('rail' as Layout),
      sel: null as string | null,
      cmp: null as string | null,
      picking: false,
      openGroup: null as Group | null,
      bloc: null as string | null,
      hover: null as string | null,
      tipX: 0,
      tipY: 0,
      playing: false,
      palOpen: false,
      palQuery: '',
      palIndex: 0,
      dockH: 0,

      async init() {
        const payload = JSON.parse(this.$refs.payload.textContent || '{}');
        dataset = payload.dataset;
        copy = payload.copy;
        swatches = {
          palette: cfg.palette.map(cssColor),
          scale: cfg.scale.map(cssColor),
          energy: {
            exporter: cssColor(cfg.energy.exporter),
            balanced: cssColor(cfg.energy.balanced),
            importer: cssColor(cfg.energy.importer),
          },
          muted: cssColor(cfg.mutedColor),
          antarctica: cssColor(cfg.antarcticaColor),
          hatch: cssColor(cfg.hatch[0]),
        };
        compareColors = cfg.compareColors.map(cssColor);

        // MapLibre is only fetched on pages that render the map
        const { createPoliticalMap } = await import('./map');
        if (gone) return;
        map = createPoliticalMap(this.$refs.map, this, {
          onHover: (key, x, y) => this.onHover(key, x, y),
          onClick: (key) => this.onClick(key),
        });

        const world = await fetchWorld(cfg.data);
        const fc = decorate(world.countries, dataset, colors);
        countries = buildCountries(fc, dataset);
        byKey = new Map(countries.map((c) => [c.key, c]));
        await map.ready;
        if (gone) return;
        map.setData(world);
        fetchRelief(cfg.relief.data).then((fc) => {
          if (!gone) map?.setRelief(fc);
        });
        this.ready = true;
        this.repaint();
        this.$nextTick(() => {
          this.measure();
          this.applyPadding();
        });

        this.$watch('globe', () => {
          map?.setGlobe();
          this.persist();
        });
        this.$watch('layout', () => {
          this.openGroup = null;
          this.persist();
          this.$nextTick(() => {
            this.measure();
            this.applyPadding();
          });
        });
        for (const key of ['lens', 'year', 'regionSel', 'popI', 'gdpI', 'energySel', 'partnerSel', 'bloc']) {
          this.$watch(key, () => this.repaint());
        }
        observer = new ResizeObserver(() => this.measure());
        observer.observe(this.$refs.filters);
      },

      destroy() {
        gone = true;
        this.stop();
        observer?.disconnect();
        map?.remove();
      },

      // ---- derived

      get filters(): Filters {
        return {
          lens: this.lens,
          year: this.year,
          regions: this.regionSel,
          popI: this.popI,
          gdpI: this.gdpI,
          energy: this.energySel,
          partner: this.partnerSel,
        };
      },

      get lensDef() {
        return lensById(this.lens);
      },

      get lensLabel() {
        return this.labelOf(this.lens);
      },

      labelOf(id: string) {
        return copy.lenses.find((l) => l.id === id)?.label ?? id;
      },

      get land() {
        return this.ready ? countries.filter((c) => !c.ant) : [];
      },

      get total() {
        return this.land.length;
      },

      get matches() {
        const f = this.filters;
        return this.land.filter((c) => passes(c, f)).length;
      },

      regionCount(code: string) {
        return this.land.filter((c) => c.region === code).length || '';
      },

      regionLabel(c: Country | null) {
        return c?.region ? (dataset.regions.find((r) => r.code === c.region)?.label ?? '') : '';
      },

      energyLabel(e: string) {
        return copy.filters.energies.find((x) => x.value === e)?.label ?? e;
      },

      partnerLabel(p: string) {
        return p === 'Other' ? copy.dossier.regional : p;
      },

      money: fmtB,

      get popLabel() {
        return this.popI ? fmtPop(POP_STEPS[this.popI]) : copy.filters.any;
      },

      get gdpLabel() {
        return this.gdpI ? fmtB(GDP_STEPS[this.gdpI]) : copy.filters.any;
      },

      get regionSummary() {
        return this.regionSel.length ? `${this.regionSel.length} ${copy.filters.selected}` : copy.filters.region_all;
      },

      get measuresSummary() {
        const parts = [this.popI && `≥ ${this.popLabel}`, this.gdpI && `≥ ${this.gdpLabel}`].filter(Boolean);
        return parts.length ? parts.join(' · ') : copy.filters.any;
      },

      get tradeSummary() {
        const n = this.energySel.length + this.partnerSel.length;
        return n ? `${n} ${copy.filters.selected}` : copy.filters.any;
      },

      get legendTag() {
        const L = this.lensDef;
        if (L.kind === 'political') return '';
        return L.fixed || L.kind === 'cat' ? String(YEAR1) : String(this.year);
      },

      get legendScale() {
        const L = this.lensDef;
        return L.kind === 'seq' ? [L.fmt(L.dom[0]), L.fmt(Math.sqrt(L.dom[0] * L.dom[1])), `${L.fmt(L.dom[1])}+`] : [];
      },

      get selected() {
        return this.sel ? (byKey.get(this.sel) ?? null) : null;
      },

      get compared() {
        return this.cmp ? (byKey.get(this.cmp) ?? null) : null;
      },

      get facts() {
        const c = this.selected?.data;
        if (!c) return [];
        const labels: Record<string, string> = {
          pop: copy.dossier.population,
          gdp: copy.dossier.gdp,
          gdppc: copy.dossier.per_capita,
        };
        return (['pop', 'gdp', 'gdppc'] as LensId[]).map((id) => {
          const L = lensById(id);
          const v = L.get(c, this.year);
          const r = rankOf(c, L, dataset.countries, this.year);
          return {
            id,
            label: labels[id],
            value: v == null ? '—' : L.fmt(v),
            rank: r ? `#${r[0]} ${copy.dossier.rank_of} ${r[1]}` : '',
          };
        });
      },

      get growth() {
        const c = this.selected?.data;
        return c?.gdp_2000 && c.gdp_2024 ? `×${(c.gdp_2024 / c.gdp_2000).toFixed(1)}` : '';
      },

      gdpSeries(c: CountryData): [number, number][] {
        return YEARS.map((y) => [y, gdpAt(c, y)] as [number, number | null]).filter((v): v is [number, number] => v[1] != null);
      },

      get soloSpark() {
        const c = this.selected?.data;
        return c ? this.spark([{ color: compareColors[0], values: this.gdpSeries(c) }], false) : null;
      },

      get compareSpark() {
        const a = this.selected?.data;
        const b = this.compared?.data;
        const series = [
          a && { color: compareColors[0], values: this.gdpSeries(a) },
          b && { color: compareColors[1], values: this.gdpSeries(b) },
        ].filter((s): s is Series => !!s);
        return series.length ? this.spark(series, true) : null;
      },

      spark(series: Series[], log: boolean) {
        return sparkline(series, this.year, log, { area: cssColor('--solitude'), cursor: cssColor('--midnight') });
      },

      get compareRows() {
        const a = this.selected?.data ?? null;
        const b = this.compared?.data ?? null;
        return (['pop', 'gdp', 'gdppc', 'exports'] as LensId[]).map((id) => {
          const L = lensById(id);
          const va = a ? L.get(a, this.year) : null;
          const vb = b ? L.get(b, this.year) : null;
          const mx = Math.max(va ?? 0, vb ?? 0) || 1;
          const bar = (v: number | null) => ({ width: v ? `${Math.max(2, (v / mx) * 100)}%` : '0%', text: v ? L.fmt(v) : '—' });
          return { id, label: this.labelOf(id), ratio: va && vb ? fmtRatio(va, vb) : '', a: bar(va), b: bar(vb) };
        });
      },

      blocsOf(c: Country | null) {
        return c ? Object.keys(dataset.blocs).filter((name) => dataset.blocs[name].includes(c.key)) : [];
      },

      get memberships() {
        return this.blocsOf(this.selected);
      },

      get sharedBlocs() {
        const b = this.blocsOf(this.compared);
        return this.memberships.filter((x) => b.includes(x));
      },

      get onlyA() {
        return this.memberships.filter((x) => !this.sharedBlocs.includes(x));
      },

      get onlyB() {
        return this.blocsOf(this.compared).filter((x) => !this.sharedBlocs.includes(x));
      },

      get tipName() {
        return this.hover ? (byKey.get(this.hover)?.name ?? '') : '';
      },

      get tipText() {
        const c = this.hover ? byKey.get(this.hover) : null;
        return c ? this.valueText(c) : '';
      },

      tipStyle() {
        const tip = this.$refs.tip;
        const w = tip?.offsetWidth ?? 0;
        const flip = this.tipX + 16 + w > this.$root.clientWidth;
        return { left: `${flip ? this.tipX - w - 16 : this.tipX + 16}px`, top: `${this.tipY + 16}px` };
      },

      valueText(c: Country) {
        const d = c.data;
        if (this.lens === 'political') return this.regionLabel(c);
        if (!d) return copy.no_data_value;
        if (this.lens === 'energy') return `${this.energyLabel(d.energy)} · ${d.source}`;
        const L = this.lensDef;
        const v = L.get(d, this.year);
        return v == null ? copy.no_data_value : `${this.lensLabel} · ${L.fmt(v)}${L.fixed ? '' : ` (${this.year})`}`;
      },

      // ---- filters

      repaint() {
        if (!map || !this.ready) return;
        const f = this.filters;
        const members = this.bloc ? dataset.blocs[this.bloc] : null;
        map.paint(
          countries.map((c) => [c.key, { ...paintOf(c, f, swatches), dim: !!members && !c.ant && !members.includes(c.key) }]),
        );
      },

      setLens(id: LensId) {
        this.lens = id;
        this.persist();
      },

      toggleRegion(code: string) {
        this.regionSel = this.regionSel.includes(code) ? this.regionSel.filter((r) => r !== code) : [...this.regionSel, code];
      },

      clearRegions() {
        this.regionSel = [];
      },

      toggleEnergy(v: string) {
        this.energySel = this.energySel.includes(v) ? this.energySel.filter((x) => x !== v) : [...this.energySel, v];
      },

      togglePartner(v: string) {
        this.partnerSel = this.partnerSel.includes(v) ? this.partnerSel.filter((x) => x !== v) : [...this.partnerSel, v];
      },

      resetAll() {
        this.regionSel = [];
        this.energySel = [];
        this.partnerSel = [];
        this.popI = 0;
        this.gdpI = 0;
      },

      // Group heads only fold in the chips layout
      toggleGroup(g: Group) {
        if (this.layout !== 'chips') return;
        this.openGroup = this.openGroup === g ? null : g;
      },

      setView(v: string) {
        this.globe = v === 'globe';
      },

      setLayout(l: Layout) {
        this.layout = l;
      },

      // ---- timeline

      togglePlay() {
        if (this.playing) return this.stop();
        if (!PLAYABLE.includes(this.lens)) this.setLens('gdp');
        if (this.year >= YEAR1) this.year = YEAR0;
        this.playing = true;
        playTimer = window.setInterval(() => {
          if (this.year >= YEAR1) return this.stop();
          this.year += 1;
        }, PLAY_MS);
      },

      stop() {
        clearInterval(playTimer);
        playTimer = 0;
        this.playing = false;
      },

      // ---- map interaction

      onHover(key: string | null, x: number, y: number) {
        const c = key ? byKey.get(key) : null;
        const active = !!c && !c.ant;
        this.hover = active ? key : null;
        if (active) {
          this.tipX = x;
          this.tipY = y;
        }
        map?.focus({ hover: this.hover });
        return active;
      },

      onClick(key: string | null) {
        const c = key ? byKey.get(key) : null;
        if (!c || c.ant) {
          if (!this.picking && this.sel) this.closeDossier();
          return;
        }
        if (this.picking) {
          if (c.key !== this.sel) this.setCompare(c.key);
          return;
        }
        this.select(c.key, true);
      },

      select(key: string, fly = false) {
        this.sel = key;
        this.cmp = null;
        this.picking = false;
        map?.focus({ select: key, compare: null });
        map?.arc(null, null);
        this.$nextTick(() => {
          this.applyPadding();
          if (fly) this.flyTo([key]);
        });
      },

      setCompare(key: string) {
        this.cmp = key;
        this.picking = false;
        map?.focus({ compare: key });
        this.$nextTick(() => {
          this.applyPadding();
          if (this.sel) this.flyTo([this.sel, key]);
          this.drawArc();
        });
      },

      drawArc() {
        const a = this.selected;
        const b = this.compared;
        map?.arc(a && b ? capitalOf(a) : null, a && b ? capitalOf(b) : null);
      },

      startPick() {
        this.picking = true;
      },

      cancelPick() {
        this.picking = false;
      },

      endCompare() {
        this.cmp = null;
        map?.focus({ compare: null });
        map?.arc(null, null);
        this.$nextTick(() => {
          this.applyPadding();
          if (this.sel) this.flyTo([this.sel]);
        });
      },

      swap() {
        [this.sel, this.cmp] = [this.cmp, this.sel];
        map?.focus({ select: this.sel, compare: this.cmp });
        this.drawArc();
      },

      focusSel() {
        if (this.sel) this.flyTo([this.sel]);
      },

      closeDossier() {
        this.sel = null;
        this.cmp = null;
        this.picking = false;
        this.bloc = null;
        map?.focus({ select: null, compare: null });
        map?.arc(null, null);
        this.$nextTick(() => this.applyPadding());
      },

      flyTo(keys: string[]) {
        const bounds = keys.flatMap((k) => (byKey.get(k) ? [byKey.get(k)!.bounds] : []));
        if (bounds.length) map?.fit(bounds);
      },

      zoomIn() {
        map?.zoomIn();
      },

      zoomOut() {
        map?.zoomOut();
      },

      home() {
        map?.home();
      },

      // ---- layout geometry, in px for MapLibre

      insets() {
        const root = this.$root.getBoundingClientRect();
        const box = (el?: HTMLElement) => el?.getBoundingClientRect();
        const filters = box(this.$refs.filters);
        const top = box(this.$refs.top);
        const dossier = box(this.$refs.dossier);
        const edge = this.layout === 'chips' && filters ? filters.bottom : (top?.bottom ?? root.top);
        return {
          left: this.layout === 'rail' && filters ? filters.right - root.left + 16 : 24,
          top: edge - root.top + 8,
          right: this.sel && dossier ? dossier.width + 40 : 24,
          bottom: this.layout === 'dock' ? this.dockH + 32 : 96,
        };
      },

      applyPadding() {
        map?.setPadding(this.insets());
      },

      measure() {
        this.dockH = this.layout === 'dock' ? this.$refs.filters.offsetHeight + 16 : 0;
      },

      // ---- command palette

      openPalette() {
        this.palOpen = true;
        this.palQuery = '';
        this.palIndex = 0;
        this.$nextTick(() => this.$refs.palIn.focus());
      },

      closePalette() {
        this.palOpen = false;
      },

      togglePalette() {
        if (this.palOpen) this.closePalette();
        else this.openPalette();
      },

      get palActions(): PaletteItem[] {
        const p = copy.palette;
        const item = (type: string, label: string, run: () => void): PaletteItem => ({ type, label, hint: '', iso: '', run });
        const sel = this.selected;
        return [
          item(p.type_view, this.globe ? p.to_flat : p.to_globe, () => {
            this.globe = !this.globe;
          }),
          ...(sel ? [item(p.type_action, `${p.compare_before} ${sel.name} ${p.compare_after}`, () => this.startPick())] : []),
          ...copy.lenses.map((l) => item(p.type_lens, `${p.color_by} ${l.label}`, () => this.setLens(l.id))),
          item(p.type_action, p.reset_filters, () => this.resetAll()),
          item(p.type_action, p.reset_view, () => this.home()),
          item(p.type_action, p.play, () => {
            if (!this.playing) this.togglePlay();
          }),
          ...copy.top.layouts.map((l) => item(p.type_layout, `${p.layout}: ${l.label}`, () => this.setLayout(l.value as Layout))),
        ];
      },

      get palItems(): PaletteItem[] {
        if (!this.ready) return [];
        const p = copy.palette;
        const q = this.palQuery.trim().toLowerCase();
        const places = this.land.map(
          (c): PaletteItem => ({
            type: p.type_country,
            label: c.name,
            hint: this.regionLabel(c),
            iso: c.iso3?.toLowerCase() ?? '',
            run: () => {
              if (this.picking && this.sel && c.key !== this.sel) this.setCompare(c.key);
              else this.select(c.key, true);
            },
          }),
        );
        if (!q) return [...this.palActions.slice(0, 3), ...places.filter((c) => p.featured.includes(c.label))];
        const score = (it: PaletteItem) => {
          const l = it.label.toLowerCase();
          if (l.startsWith(q) || it.iso === q) return 0;
          if (l.split(/[\s.]+/).some((w) => w.startsWith(q))) return 1;
          return l.includes(q) ? 2 : 9;
        };
        return [...places, ...this.palActions]
          .map((it) => [score(it), it] as const)
          .filter((x) => x[0] < 9)
          .sort((a, b) => a[0] - b[0] || (a[1].type === p.type_country ? -1 : 1))
          .slice(0, 9)
          .map((x) => x[1]);
      },

      palMove(d: number) {
        this.palIndex = Math.max(0, Math.min(this.palItems.length - 1, this.palIndex + d));
      },

      palRun(i?: number) {
        const it = this.palItems[i ?? this.palIndex];
        if (!it) return;
        this.closePalette();
        it.run();
      },

      // ---- keyboard

      onSlash(e: KeyboardEvent) {
        const el = document.activeElement as HTMLInputElement | null;
        if (el && /INPUT|TEXTAREA/.test(el.tagName) && el.type !== 'range') return;
        e.preventDefault();
        this.openPalette();
      },

      onEscape() {
        if (this.palOpen) this.closePalette();
        else if (this.picking) this.picking = false;
        else if (this.openGroup) this.openGroup = null;
        else if (this.sel) this.closeDossier();
      },

      persist() {
        try {
          localStorage.setItem(STORAGE, JSON.stringify({ lens: this.lens, globe: this.globe, layout: this.layout }));
        } catch {
          // storage may be unavailable
        }
      },
    };
  });
}
