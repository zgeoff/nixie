import { SendRefusedError } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import type { CallAccount, CallContext } from '../accounts/make-account-caller.ts';
import type { GoogleReply, GoogleRequest } from './call-google.ts';
import { pickEarlierChange } from './pick-earlier-change.ts';
import { SignInEndedError } from './sign-in-ended-error.ts';

export type RefusedReply = Extract<GoogleReply, { kind: 'refused' }> & {
  // Whether an earlier request of the same attempt made a change, which stays.
  readonly hasChanged: boolean;
};

export type AskedReply = Extract<GoogleReply, { kind: 'ok' }> | RefusedReply;

// One request of a send. It returns what Google answered or why Google refused it, and throws for the
// rest: a SendRefusedError, which says whether the attempt changed something before, and any other error
// when nobody can tell what became of the attempt.
export type AskGoogle = (request: GoogleRequest) => Promise<AskedReply>;

// Makes the one way in which an attempt or a look asks Google.
export function makeAskGoogle(
  callAccount: CallAccount,
  context: CallContext,
  accountID: string,
): AskGoogle {
  const attempt = { hasChanged: false };

  return async (request) => {
    const isRead = (request.method ?? 'GET') === 'GET';

    const reply = await callOrRefuse(() => callAccount(context, accountID, request), {
      isRead,
      hasChanged: attempt.hasChanged,
      signal: context.signal,
    });

    return match(reply)
      .returnType<AskedReply>()
      .with({ kind: 'ok' }, (answered) => {
        attempt.hasChanged ||= !isRead;

        return answered;
      })
      .with({ kind: 'refused' }, (refused) => ({ ...refused, hasChanged: attempt.hasChanged }))
      .with({ kind: 'rate-limited' }, (limited) => {
        throw toLimitError(limited.retryAfterMs, attempt.hasChanged);
      })
      .with({ kind: 'unauthorised' }, () => {
        throw new SignInEndedError(pickEarlierChange(attempt.hasChanged));
      })
      .with({ kind: 'server-error' }, (failed) => {
        const words = `Google failed with ${String(failed.status)}.`;

        // Google may have made the change before it failed.
        throw isRead ? toReadError(words, attempt.hasChanged) : new Error(words);
      })
      .exhaustive();
  };
}

interface Asking {
  readonly isRead: boolean;
  readonly hasChanged: boolean;
  readonly signal: AbortSignal;
}

async function callOrRefuse(
  call: () => Promise<GoogleReply>,
  asking: Asking,
): Promise<GoogleReply> {
  try {
    return await call();
  } catch (error) {
    if (error instanceof SendRefusedError) {
      throw asking.hasChanged
        ? new SendRefusedError(error.message, { mayHaveChanged: true })
        : error;
    }

    throw asking.isRead && !asking.signal.aborted
      ? toReadError('Google gave no answer.', asking.hasChanged)
      : error;
  }
}

// A read that fails changed nothing, so nixie may try the attempt again, unless it changed something
// before the read.
function toReadError(words: string, hasChanged: boolean): Error {
  return hasChanged ? new Error(words) : new SendRefusedError(words, { canClear: true });
}

function toLimitError(retryAfterMs: number | null, hasChanged: boolean): Error {
  const words =
    retryAfterMs === null
      ? 'Google takes no more requests from this account for now.'
      : `Google asks to wait ${String(Math.ceil(retryAfterMs / 1000))} seconds before the next request.`;

  return hasChanged
    ? new Error(words)
    : new SendRefusedError(words, {
        canClear: true,
        ...(retryAfterMs === null ? {} : { retryAfterMs }),
      });
}
