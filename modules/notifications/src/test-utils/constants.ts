import type { BrowserCount } from '../decide/pick-plan.ts';

// Things that wait in a garden, one of each level, and the same as a notice covered them.
export const BED = {
  subject: { type: 'garden.bed', id: 'a' },
  sinceMs: 100,
  level: 'alert',
} as const;

export const PATH = {
  subject: { type: 'garden.bed', id: 'b' },
  sinceMs: 200,
  level: 'silent',
} as const;

export const GATE = {
  subject: { type: 'garden.bed', id: 'c' },
  sinceMs: 300,
  level: 'urgent',
} as const;

export const COVERED_BED = { type: 'garden.bed', id: 'a', sinceMs: 100, isNew: false } as const;
export const COVERED_PATH = { type: 'garden.bed', id: 'b', sinceMs: 200, isNew: false } as const;

// One browser that shows nothing, and one that shows a count.
export const PHONE: BrowserCount = { browserID: 'phone', shownCount: null, toldCount: null };
export const DESK: BrowserCount = { browserID: 'desk', shownCount: 2, toldCount: 2 };
export const HOUR_MS = 3_600_000;
