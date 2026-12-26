import { SendRefusedError } from '@heynixie/kernel';
import type { Clock } from '@heynixie/kernel';
import { toSettledResult } from '@zgeoff/std';
import type { GoogleReply } from '../wire/call-google.ts';
import { pickReadWaitMs } from '../wire/pick-read-wait-ms.ts';
import type { CallAccount } from './make-account-caller.ts';

// Makes a caller that asks again within seconds when Google fails a read. Only a read goes out again
// here: nobody can tell what a write that failed did.
export function makePatientCaller(callAccount: CallAccount, clock: Clock): CallAccount {
  return async (context, accountID, request) => {
    if ((request.method ?? 'GET') !== 'GET') {
      return callAccount(context, accountID, request);
    }

    const startedAtMs = clock.now();

    for (let tries = 1; ; tries += 1) {
      const settled = await toSettledResult(callAccount(context, accountID, request));

      const waitMs = canClear(settled)
        ? pickReadWaitMs({
            tries,
            elapsedMs: clock.now() - startedAtMs,
            retryAfterMs: findRetryAfterMs(settled),
          })
        : null;

      if (waitMs !== null && !context.signal.aborted) {
        await clock.sleep(waitMs, context.signal);
      }

      if (waitMs === null || context.signal.aborted) {
        return getReply(settled);
      }
    }
  };
}

type Settled = PromiseSettledResult<GoogleReply>;

// Whether the same read may work a moment later.
function canClear(settled: Settled): boolean {
  if (settled.status === 'fulfilled') {
    return settled.value.kind === 'rate-limited' || settled.value.kind === 'server-error';
  }

  return !(settled.reason instanceof SendRefusedError) || settled.reason.canClear;
}

function findRetryAfterMs(settled: Settled): number | null {
  return settled.status === 'fulfilled' && settled.value.kind === 'rate-limited'
    ? settled.value.retryAfterMs
    : null;
}

function getReply(settled: Settled): GoogleReply {
  if (settled.status === 'rejected') {
    throw settled.reason;
  }

  return settled.value;
}
