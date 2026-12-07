import type { APIContext, ChallengeFor, Identity } from '@heynixie/api';
import { checkAdminPasskey, throwAdminRefusal } from '@heynixie/api';
import type { ContractInputs } from '@heynixie/contract';
import type { KeyAnswer } from '../lock/open-entry-key';
import type { VaultService } from '../vault-service';
import { throwKeyRefusal } from './throw-key-refusal';

interface OpeningCheck {
  readonly caller: Identity;
  readonly assertion: ContractInputs['vault']['reveal']['passkey'];
  readonly binding: ChallengeFor;
  readonly account: string;

  // what the call brought to open the entry's key, which counts only beside an assertion
  readonly keyAnswer: KeyAnswer | undefined;
}

type OpeningErrors = Parameters<typeof throwAdminRefusal>[1] &
  Parameters<typeof throwKeyRefusal>[1];

interface OpeningDeps {
  readonly context: APIContext;
  readonly service: Pick<VaultService, 'readKeyRefusal'>;
}

// The passkey check of a call that opens a locked entry. It checks the tap and its binding first,
// and then the key in the same transaction, so a key that does not open the entry records no use
// of the passkey. It ends the procedure with the typed error of either refusal.
export async function checkOpeningPasskey(
  deps: OpeningDeps,
  check: OpeningCheck,
  errors: OpeningErrors,
): Promise<void> {
  const refusal = await checkAdminPasskey(deps.context, {
    caller: check.caller,
    assertion: check.assertion,
    binding: check.binding,
    after: (tx) => deps.service.readKeyRefusal(tx, check.account, check.keyAnswer),
  });

  if (refusal?.status === 'refused') {
    throwKeyRefusal(refusal.refusal, errors);
  }

  if (refusal !== null) {
    throwAdminRefusal(refusal, errors);
  }
}
