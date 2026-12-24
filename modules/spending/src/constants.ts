// From the shortest to the longest.
export const PERIODS = ['day', 'week', 'month'] as const;
export const CHARGE_SUBJECT_TYPE = 'spending.charge';
export const MODEL_SUBJECT_TYPE = 'spending.model';

export const SPENDING_KINDS = {
  charged: 'spending.charged',
  credited: 'spending.credited',
  requested: 'spending.requested',
} as const;

// Two zones are never further apart than this, so a charge dated later came from a wrong clock.
export const MOST_DAYS_AHEAD = 2;
export const MICROS_IN_DOLLAR = 1_000_000;

// Far above any real cost, and low enough that a year of them adds up as a whole number.
export const MOST_DOLLARS = 1_000_000;

export const CHANGES_SPENDING = {
  changesData: true,
  undoable: false,
  destinations: [],
  widensAccess: false,
} as const;

export const READS_SPENDING = {
  changesData: false,
  undoable: false,
  destinations: [],
  widensAccess: false,
} as const;
