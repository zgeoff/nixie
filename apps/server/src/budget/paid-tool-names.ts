import type { BudgetLimit } from '@heynixie/budgets';

// The tools that charge a price for each call. Each takes the built-in budgets `<name>-day` and
// `<name>-month`, so a tool joins this list in the change that gives it `paid`.
export const paidToolNames: readonly string[] = ['web.search', 'image.draw', 'audio.listen'];

// The built-in budgets of the paid tools, so a deployment whose definitions leave out the starter
// budgets file keeps the same amounts. A test holds them equal to that file, in ID order.
export const paidToolBudgets: readonly BudgetLimit[] = [
  { id: 'audio.listen-day', counts: 'tool:audio.listen', limitMicros: 1_000_000, period: 'day' },
  {
    id: 'audio.listen-month',
    counts: 'tool:audio.listen',
    limitMicros: 10_000_000,
    period: 'month',
  },
  { id: 'image.draw-day', counts: 'tool:image.draw', limitMicros: 2_000_000, period: 'day' },
  { id: 'image.draw-month', counts: 'tool:image.draw', limitMicros: 20_000_000, period: 'month' },
  { id: 'web.search-day', counts: 'tool:web.search', limitMicros: 5_000_000, period: 'day' },
  { id: 'web.search-month', counts: 'tool:web.search', limitMicros: 50_000_000, period: 'month' },
];
