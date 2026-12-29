import type { Impact } from '@heynixie/kernel';

export const SCHEDULE_IMPACT = {
  changesData: true,
  destinations: [],
  undoable: false,
  widensAccess: false,
} as const satisfies Impact;
