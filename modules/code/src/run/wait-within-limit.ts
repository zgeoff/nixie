import type { Clock } from '@heynixie/kernel';

export type WithinLimit<T> =
  | { readonly kind: 'settled'; readonly value: T }
  | { readonly kind: 'failed'; readonly error: unknown }
  | { readonly kind: 'timed-out' };

// Waits for the work until the deadline on the clock. Work that settles later goes on unwatched.
export async function waitWithinLimit<T>(
  work: Promise<T>,
  clock: Clock,
  deadlineMs: number,
): Promise<WithinLimit<T>> {
  const watched = watchWork(work);

  // Promise.race takes the first settled input in order, so a deadline already past must win here.
  if (deadlineMs <= clock.now()) {
    return { kind: 'timed-out' };
  }

  const settled = new AbortController();

  try {
    return await Promise.race([watched, sleepUntil(clock, deadlineMs, settled.signal)]);
  } finally {
    settled.abort();
  }
}

async function watchWork<T>(work: Promise<T>): Promise<WithinLimit<T>> {
  try {
    return { kind: 'settled', value: await work };
  } catch (error) {
    return { kind: 'failed', error };
  }
}

async function sleepUntil(
  clock: Clock,
  deadlineMs: number,
  settled: AbortSignal,
): Promise<{ readonly kind: 'timed-out' }> {
  await clock.sleep(deadlineMs - clock.now(), settled);

  return { kind: 'timed-out' };
}
