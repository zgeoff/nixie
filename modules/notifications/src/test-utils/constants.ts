// Things that wait in a garden, one of each level, and the same as a notice covered them.
export const BED = {
  subject: { type: 'garden.bed', id: 'a' },
  sinceMs: 100,
  level: 'alert',
  text: 'Water the roses',
} as const;

export const PATH = {
  subject: { type: 'garden.bed', id: 'b' },
  sinceMs: 200,
  level: 'silent',
  text: 'Weed the path',
} as const;

export const GATE = {
  subject: { type: 'garden.bed', id: 'c' },
  sinceMs: 300,
  level: 'urgent',
  text: 'Close the gate',
} as const;

export const COVERED_BED = { type: 'garden.bed', id: 'a', sinceMs: 100, isNew: false } as const;
export const COVERED_PATH = { type: 'garden.bed', id: 'b', sinceMs: 200, isNew: false } as const;
export const HOUR_MS = 3_600_000;
export const PUSH_ORIGIN = 'https://push.example.test';
export const OTHER_PUSH_ORIGIN = 'https://other-push.example.test';
export const NIXIE_ORIGIN = 'https://nixie.example.org';
