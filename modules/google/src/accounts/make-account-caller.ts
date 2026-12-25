import { SendRefusedError } from '@heynixie/kernel';
import type { FeatureNetwork, ReadTx } from '@heynixie/kernel';
import { readAccount } from '../state/read-account.ts';
import type { GoogleScope, GoogleSignIns } from '../types.ts';
import { callGoogle } from '../wire/call-google.ts';
import type { GoogleReply, GoogleRequest } from '../wire/call-google.ts';
import type { AccountMemory } from './types.ts';

// What a worker, an attempt and a probe all have.
export interface CallContext {
  readonly read: <T>(work: (tx: ReadTx<GoogleScope>) => Promise<T>) => Promise<T>;
  readonly network: Pick<FeatureNetwork, 'fetch'>;
  readonly signal: AbortSignal;
}

export type CallAccount = (
  context: CallContext,
  accountID: string,
  request: GoogleRequest,
) => Promise<GoogleReply>;

interface CallerParts {
  readonly signIns: Pick<GoogleSignIns, 'seal'>;
  readonly memory: Pick<AccountMemory, 'lastWorkedAtMs' | 'refused'>;
}

// Makes the one way in which every request of an account leaves. It reads the account before each one, so
// turning it off or forgetting it stops the next request of a job of several.
export function makeAccountCaller(parts: CallerParts): CallAccount {
  return async (context, accountID, request) => {
    const now = await context.read(async (tx) => ({
      account: await readAccount(tx, accountID),
      nowMs: tx.nowMs,
    }));

    const account = now.account;

    if (account === null) {
      throw new SendRefusedError('This Google account is no longer connected to nixie.', {
        changed: 'nothing',
      });
    }

    if (!account.isOn) {
      throw new SendRefusedError('This Google account is turned off in nixie.', {
        changed: 'nothing',
      });
    }

    if (account.state === 'ended') {
      return { kind: 'ended' };
    }

    const reply = await callGoogle(
      {
        network: context.network,
        signal: context.signal,
        secret: parts.signIns.seal(account.signInRef),
        nowMs: now.nowMs,
      },
      request,
    );

    if (reply.kind === 'ok') {
      parts.memory.lastWorkedAtMs.set(accountID, now.nowMs);

      // Google takes the sign-in again before any worker wrote the refusal down, so nothing broke.
      parts.memory.refused.delete(accountID);
    }

    if (reply.kind === 'unauthorised' && account.state === 'working') {
      parts.memory.refused.set(accountID, account.signedInSeq);
    }

    return reply;
  };
}
