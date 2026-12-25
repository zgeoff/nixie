import { SendRefusedError } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import type { CallAccount, CallContext } from '../accounts/make-account-caller.ts';
import type { GoogleReply, GoogleRequest } from './call-google.ts';
import { SignInEndedError } from './sign-in-ended-error.ts';

export type AskedReply = Extract<GoogleReply, { kind: 'ok' | 'refused' }>;

// One request of a send. It returns what Google answered or why Google refused it, and throws for the
// rest: a SendRefusedError when nothing changed, and any other error when nobody can tell.
export type AskGoogle = (request: GoogleRequest) => Promise<AskedReply>;

export function makeAskGoogle(
  callAccount: CallAccount,
  context: CallContext,
  accountID: string,
): AskGoogle {
  return async (request) => {
    const isRead = (request.method ?? 'GET') === 'GET';

    const reply = await callOrRefuse(() => callAccount(context, accountID, request), {
      isRead,
      signal: context.signal,
    });

    return match(reply)
      .returnType<AskedReply>()
      .with({ kind: 'ok' }, { kind: 'refused' }, (answered) => answered)
      .with({ kind: 'rate-limited' }, (limited) => {
        const retryAfterMs = limited.retryAfterMs;

        throw new SendRefusedError('Google asks nixie to wait before the next request.', {
          canClear: true,
          ...(retryAfterMs === null ? {} : { retryAfterMs }),
        });
      })
      .with({ kind: 'unauthorised' }, () => {
        throw new SignInEndedError();
      })
      .with({ kind: 'server-error' }, (failed) => {
        const words = `Google failed with ${String(failed.status)}.`;

        // Google may have made the change before it failed.
        throw isRead ? new SendRefusedError(words, { canClear: true }) : new Error(words);
      })
      .exhaustive();
  };
}

interface Asking {
  readonly isRead: boolean;
  readonly signal: AbortSignal;
}

// A read that breaks off changed nothing, so nixie may try it again.
async function callOrRefuse(
  call: () => Promise<GoogleReply>,
  asking: Asking,
): Promise<GoogleReply> {
  try {
    return await call();
  } catch (error) {
    if (!asking.isRead || asking.signal.aborted || error instanceof SendRefusedError) {
      throw error;
    }

    throw new SendRefusedError('Google gave no answer.', { canClear: true });
  }
}
