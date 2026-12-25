import type { Period } from './types.ts';

export const PERIOD_LABELS = [
  { period: 'day', label: 'Today', each: 'day' },
  { period: 'week', label: 'This week', each: 'week' },
  { period: 'month', label: 'This month', each: 'month' },
] as const satisfies readonly {
  readonly period: Period;
  readonly label: string;
  readonly each: string;
}[];
