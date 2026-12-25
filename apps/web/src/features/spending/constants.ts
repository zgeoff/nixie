import type { Period } from './types.ts';

export const PERIOD_LABELS = [
  { period: 'day', label: 'Today' },
  { period: 'week', label: 'This week' },
  { period: 'month', label: 'This month' },
] as const satisfies readonly { readonly period: Period; readonly label: string }[];
