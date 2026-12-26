import type { Clock } from '@heynixie/kernel';

// How long a provider has to answer that it ended a secret.
const TELL_TIMEOUT_MS = 30_000;

export async function waitForTellTimeout(clock: Clock, signal: AbortSignal): Promise<'unknown'> {
  await clock.sleep(TELL_TIMEOUT_MS, signal);

  return 'unknown';
}
