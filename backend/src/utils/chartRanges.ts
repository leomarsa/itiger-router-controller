/** A window for the charts, in hours, and how wide each point is, in seconds. */
export const CHART_RANGES = new Map([
  ['1h', { hours: 1, step: 60 }], ['6h', { hours: 6, step: 120 }], ['24h', { hours: 24, step: 600 }],
  ['7d', { hours: 168, step: 3600 }], ['30d', { hours: 720, step: 14_400 }],
]);
