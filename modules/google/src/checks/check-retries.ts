import type { HealthCheck } from '@heynixie/kernel';
import type { AccountRetry } from '../accounts/types.ts';

// One failure passes by itself. This many in a row, about 7 minutes of them, are worth a look.
const FAILING_TRIES = 3;

// Whether an account keeps failing though its sign-in works.
export function checkRetries(
  retries: readonly Pick<AccountRetry, 'tries'>[],
): Awaited<ReturnType<HealthCheck['check']>> {
  const failing = retries.filter((retry) => retry.tries >= FAILING_TRIES).length;

  if (failing === 0) {
    return { isReady: true };
  }

  const accounts = failing === 1 ? 'one Google account' : `${String(failing)} Google accounts`;

  return { isReady: false, reason: `Google keeps failing the check of ${accounts}.` };
}
