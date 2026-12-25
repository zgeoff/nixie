import type { HealthCheck } from '@heynixie/kernel';
import type { AccountMemory } from '../accounts/types.ts';

// Whether an account keeps failing though its sign-in works. A reason goes to the log too, so it names
// the account by its ID.
export function checkRetries(
  memory: Pick<AccountMemory, 'polls' | 'retries'>,
): Awaited<ReturnType<HealthCheck['check']>> {
  const reasons = [
    { failing: collectFailing(memory.polls), work: 'the look for new mail' },
    { failing: collectFailing(memory.retries), work: 'the daily check' },
  ]
    .filter((one) => one.failing.length > 0)
    .map((one) => `Google keeps failing ${one.work} of ${one.failing.join(', ')}.`);

  return reasons.length === 0 ? { isReady: true } : { isReady: false, reason: reasons.join(' ') };
}

// One failure passes by itself. This many in a row, about 7 minutes of them, are worth a look.
const FAILING_TRIES = 3;

function collectFailing(retries: AccountMemory['retries']): string[] {
  return [...retries]
    .filter(([, retry]) => retry.tries >= FAILING_TRIES)
    .map(([accountID]) => accountID);
}
