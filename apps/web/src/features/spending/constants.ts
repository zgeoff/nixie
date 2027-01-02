import type { Period } from './types.ts';

export const PERIOD_LABELS = [
  { value: 'day', label: 'Today' },
  { value: 'week', label: 'This week' },
  { value: 'month', label: 'This month' },
] as const satisfies readonly { readonly value: Period; readonly label: string }[];
