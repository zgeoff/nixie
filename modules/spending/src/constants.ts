// From the shortest to the longest.
export const PERIODS = ['day', 'week', 'month'] as const;
export const CHARGE_SUBJECT_TYPE = 'spending.charge';
export const REQUEST_SUBJECT_TYPE = 'spending.request';
export const RATE_SUBJECT_TYPE = 'spending.rate';

export const SPENDING_KINDS = {
  charged: 'spending.charged',
  priced: 'spending.priced',
  credited: 'spending.credited',
  requested: 'spending.requested',
  rateRead: 'spending.rate-read',
} as const;

export const MICROS_IN_DOLLAR = 1_000_000;

export const READS_SPENDING = {
  changesData: false,
  undoable: false,
  destinations: [],
  widensAccess: false,
} as const;
