import day from './models-day.json' with { type: 'json' };

// The day that the prices in models.json were last listed, as YYYY-MM-DD.
export const PRICES_FROM = day.listedOn;
