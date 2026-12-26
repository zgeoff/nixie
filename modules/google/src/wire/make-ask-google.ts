import { SendRefusedError } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import type { CallAccount, CallContext } from '../accounts/make-account-caller.ts';
import type { GoogleReply, GoogleRequest } from './call-google.ts';
import { SignInEndedError } from './sign-in-ended-error.ts';

type Changed = SendRefusedError['changed'];

export type RefusedReply = Extract<GoogleReply, { kind: 'refused' }> & {
  // unknown once an earlier request of the same attempt made a change, which stays.
  readonly changed: Changed;
};

export type AskedReply = Extract<GoogleReply, { kind: 'ok' }> | RefusedReply;

// One request of a send. It returns what Google answered or why Google refused it, and throws for the
// rest: a SendRefusedError, which says whether the attempt changed something before, and any other error
// when nobody can tell what became of the attempt.
export type AskGoogle = (request: GoogleRequest) => Promise<AskedReply>;

// The sign-in still renews, so a new one may not help, and the account may work again by itself.
const REFUSED_SIGN_IN_WORDS =
  'Google refuses the sign-in of this account for now. nixie keeps trying, so try again later.';

// Makes the one way in which an attempt or a look asks Google.
export function makeAskGoogle(
  callAccount: CallAccount,
  context: CallContext,
  accountID: string,
): AskGoogle {
  const attempt: { changed: Changed } = { changed: 'nothing' };

  return async (request) => {
    const isRead = (request.method ?? 'GET') === 'GET';

    const reply = await callOrRefuse(() => callAccount(context, accountID, request), {
      isRead,
      changed: attempt.changed,
    });

    return match(reply)
      .returnType<AskedReply>()
      .with({ kind: 'ok' }, (answered) => {
        if (!isRead) {
          attempt.changed = 'unknown';
        }

        return answered;
      })
      .with({ kind: 'refused' }, (refused) => ({ ...refused, changed: attempt.changed }))
      .with({ kind: 'rate-limited' }, (limited) => {
        throw toLimitError(limited.retryAfterMs, attempt.changed);
      })
      .with({ kind: 'ended' }, () => {
        throw new SignInEndedError({ changed: attempt.changed });
      })
      .with({ kind: 'unauthorised' }, () => {
        throw new SendRefusedError(REFUSED_SIGN_IN_WORDS, { changed: attempt.changed });
      })
      .with({ kind: 'server-error' }, (failed) => {
        const words = `Google failed with ${String(failed.status)}.`;

        // Google may have made the change before it failed.
        throw isRead ? toReadError(words, attempt.changed) : new Error(words);
      })
      .exhaustive();
  };
}

interface Asking {
  readonly isRead: boolean;

  // What the attempt changed before this request.
  readonly changed: Changed;
}

async function callOrRefuse(
  call: () => Promise<GoogleReply>,
  asking: Asking,
): Promise<GoogleReply> {
  try {
    return await call();
  } catch (error) {
    if (error instanceof SendRefusedError) {
      throw toAttemptRefusal(error, asking);
    }

    throw asking.isRead ? toReadError('Google gave no answer.', asking.changed) : error;
  }
}

// The refusal of one request, as it holds for the whole attempt. It is a new error, because the kernel
// can't tell that the requests before one that the network refused only read.
function toAttemptRefusal(error: SendRefusedError, asking: Asking): SendRefusedError {
  const isLost = error.changed === 'unknown' && !asking.isRead;

  if (asking.changed === 'unknown' || isLost) {
    return new SendRefusedError(error.message, { changed: 'unknown' });
  }

  return new SendRefusedError(error.message, {
    changed: 'nothing',
    canClear: error.canClear,
    ...(error.retryAfterMs === null ? {} : { retryAfterMs: error.retryAfterMs }),
  });
}

// A read that fails changed nothing, so nixie may try the attempt again, unless it changed something
// before the read.
function toReadError(words: string, changed: Changed): Error {
  return changed === 'unknown'
    ? new Error(words)
    : new SendRefusedError(words, { changed, canClear: true });
}

function toLimitError(retryAfterMs: number | null, changed: Changed): Error {
  const words =
    retryAfterMs === null
      ? 'Google takes no more requests from this account for now.'
      : `Google asks to wait ${String(Math.ceil(retryAfterMs / 1000))} seconds before the next request.`;

  return changed === 'unknown'
    ? new Error(words)
    : new SendRefusedError(words, {
        changed,
        canClear: true,
        ...(retryAfterMs === null ? {} : { retryAfterMs }),
      });
}
