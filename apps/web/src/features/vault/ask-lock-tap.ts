import type { ContractInputs } from '@heynixie/contract';
import { P, match } from 'ts-pattern';
import { describeUnfinished } from '../../system/errors/describe-request-error.ts';
import type { AskedTap } from '../../system/passkeys/types.ts';
import type { NixieClient } from '../../system/types.ts';
import { LockStepError } from './lock-step-error.ts';
import type { LockNeeds } from './types.ts';

type Purpose = ContractInputs['session']['askTap']['purpose'];

export type AskedLockTap = Pick<AskedTap, 'options' | 'passkeys'> & { readonly tapKey: LockNeeds };

// Asks nixie what a tap that changes the lock takes. It throws when nixie can take none.
export async function askLockTap(nixie: NixieClient, purpose: Purpose): Promise<AskedLockTap> {
  const asked = await nixie.client.session.askTap({ purpose });

  return match(asked)
    .returnType<AskedLockTap>()
    .with({ kind: 'asked', tapKey: P.nonNullable }, (answer) => answer)
    .with({ kind: 'asked' }, () => {
      throw new LockStepError('No locks are set up here, so nothing changed.');
    })
    .with({ kind: 'no-passkey' }, () => {
      throw new LockStepError('This takes a passkey, so nothing changed. Add one first.');
    })
    .with({ kind: 'invalid' }, (invalid) => {
      throw new LockStepError(describeUnfinished(invalid));
    })
    .exhaustive();
}
