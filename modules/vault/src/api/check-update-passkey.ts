import type { APIContext, Identity } from '@heynixie/api';
import { checkAdminPasskey, throwAdminRefusal } from '@heynixie/api';
import type { ContractInputs } from '@heynixie/contract';
import type { KeyAnswer } from '../lock/open-entry-key';
import type { VaultService } from '../vault-service';
import { checkOpeningPasskey } from './check-opening-passkey';

type UpdateInput = ContractInputs['vault']['update'];

interface UpdateCheck {
  readonly caller: Identity;
  readonly assertion: UpdateInput['passkey'];
  readonly fields: Omit<UpdateInput, 'passkey' | 'prf' | 'entryKey'>;

  // what the call brought to open the key of a locked entry that gets a new secret; undefined for
  // any other update
  readonly keyAnswer: KeyAnswer | undefined;

  // whether the update gives a new secret to an entry that is locked
  readonly isLockedSecret: boolean;
}

type UpdateErrors = Parameters<typeof checkOpeningPasskey>[2];

interface UpdateDeps {
  readonly context: APIContext;
  readonly service: Pick<VaultService, 'bind' | 'readKeyRefusal'>;
}

// The passkey check of an update. A new secret on a locked entry takes a fresh tap bound to that
// entry, with what opens the entry's key, and any other update takes the tap of a vault write. It
// returns the state of the entry that the update refuses, or null when the update goes ahead.
export async function checkUpdatePasskey(
  deps: UpdateDeps,
  check: UpdateCheck,
  errors: UpdateErrors,
): Promise<'not_found' | 'forgotten' | null> {
  const digest = await deps.service.bind({ op: 'update', fields: check.fields });

  if (check.isLockedSecret) {
    const account = check.fields.account;

    return checkOpeningPasskey(
      deps,
      {
        caller: check.caller,
        assertion: check.assertion,
        binding: { kind: 'locked_answer', account, op: 'update', digest },
        account,
        keyAnswer: check.keyAnswer,
        refusedStates: ['not_found', 'forgotten'],
      },
      errors,
    );
  }

  const refusal = await checkAdminPasskey(deps.context, {
    caller: check.caller,
    assertion: check.assertion,
    binding: { kind: 'vault_write', op: 'update', digest },
  });

  if (refusal !== null) {
    throwAdminRefusal(refusal, errors);
  }

  return null;
}
