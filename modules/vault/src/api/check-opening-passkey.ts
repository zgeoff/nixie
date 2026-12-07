import type { APIContext, ChallengeFor, Identity } from '@heynixie/api';
import { checkAdminPasskey, throwAdminRefusal } from '@heynixie/api';
import type { ContractInputs } from '@heynixie/contract';
import type { KeyAnswer } from '../lock/open-entry-key';
import type { RefusedState } from '../lock/read-key-refusal';
import type { VaultService } from '../vault-service';
import { throwKeyRefusal } from './throw-key-refusal';

interface OpeningCheck<Refused extends RefusedState> {
  readonly caller: Identity;
  readonly assertion: ContractInputs['vault']['reveal']['passkey'];
  readonly binding: ChallengeFor;
  readonly account: string;

  // what the call brought to open the entry's key, which counts only beside an assertion
  readonly keyAnswer: KeyAnswer | undefined;

  // the states of the entry in which the call does nothing
  readonly refusedStates: readonly Refused[];
}

type OpeningErrors = Parameters<typeof throwAdminRefusal>[1] &
  Parameters<typeof throwKeyRefusal>[1];

interface OpeningDeps {
  readonly context: APIContext;
  readonly service: Pick<VaultService, 'readKeyRefusal'>;
}

// The passkey check of a call that opens a locked entry: the tap and its binding, then the entry's
// state and the key in the same transaction, so a refusal for either records no use of the passkey.
// It throws the typed error of a refused tap or key, and returns the entry state the call refuses.
export async function checkOpeningPasskey<Refused extends RefusedState>(
  deps: OpeningDeps,
  check: OpeningCheck<Refused>,
  errors: OpeningErrors,
): Promise<Refused | null> {
  const refusal = await checkAdminPasskey(deps.context, {
    caller: check.caller,
    assertion: check.assertion,
    binding: check.binding,
    after: (tx) =>
      deps.service.readKeyRefusal(tx, {
        account: check.account,
        answer: check.keyAnswer,
        refusedStates: check.refusedStates,
      }),
  });

  if (refusal === null) {
    return null;
  }

  if (refusal.status !== 'refused') {
    throwAdminRefusal(refusal, errors);
  }

  if (refusal.refusal.kind === 'key') {
    throwKeyRefusal(refusal.refusal.refusal, errors);
  }

  return refusal.refusal.state;
}
