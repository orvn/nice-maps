export const fmtPop = (v: number) =>
  v >= 1000 ? `${(v / 1000).toFixed(2)}B` : v >= 10 ? `${v.toFixed(1)}M` : `${v.toFixed(2)}M`;

export const fmtB = (v: number) =>
  v >= 1000 ? `$${(v / 1000).toFixed(v >= 10000 ? 1 : 2)}T` : `$${Math.round(v)}B`;

export const fmtUsd = (v: number) => `$${Math.round(v).toLocaleString('en-US')}`;

export const fmtRatio = (a: number, b: number) => `${(Math.max(a, b) / Math.min(a, b)).toFixed(1)}×`;
