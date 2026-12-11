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

type UpdateVerdict =
  | { readonly kind: 'refused'; readonly state: 'not_found' | 'forgotten' }
  | { readonly kind: 'go'; readonly isTapped: boolean };

type UpdateErrors = Parameters<typeof checkOpeningPasskey>[2];

interface UpdateDeps {
  readonly context: APIContext;
  readonly service: Pick<VaultService, 'bind' | 'readGroupWidening' | 'readKeyRefusal'>;
}

// The passkey check of an update: a fresh tap for a new secret on a locked entry, the tap of a vault
// write for a move to a widened group, and none for any other update. It returns the state of the
// entry that the update refuses, or whether the update goes ahead with a tap behind it.
export async function checkUpdatePasskey(
  deps: UpdateDeps,
  check: UpdateCheck,
  errors: UpdateErrors,
): Promise<UpdateVerdict> {
  if (check.isLockedSecret) {
    const account = check.fields.account;

    const digest = await deps.service.bind({ op: 'update', fields: check.fields });

    const state = await checkOpeningPasskey(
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

    return state === null ? { kind: 'go', isTapped: true } : { kind: 'refused', state };
  }

  const group = check.fields.group;

  if (
    group === undefined ||
    !(await deps.service.readGroupWidening({ account: check.fields.account, group }))
  ) {
    return { kind: 'go', isTapped: false };
  }

  const refusal = await checkAdminPasskey(deps.context, {
    caller: check.caller,
    assertion: check.assertion,
    binding: {
      kind: 'vault_write',
      op: 'update',
      digest: await deps.service.bind({ op: 'update', fields: check.fields }),
    },
  });

  if (refusal !== null) {
    throwAdminRefusal(refusal, errors);
  }

  return { kind: 'go', isTapped: true };
}
