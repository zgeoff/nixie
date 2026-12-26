import type { ForgetProgress } from './run-forget-all.ts';

// How far a forget of several items got.
export function formatForgetCounts(
  progress: ForgetProgress,
  remaining: 'exact' | 'upper' = 'exact',
): string {
  const noun = progress.forgotten === 1 ? 'item' : 'items';

  return `${String(progress.forgotten)} ${noun} forgotten, ${remaining === 'upper' ? 'at most ' : ''}${String(progress.left)} left.`;
}
