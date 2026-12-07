import type { FeatureID } from '@heynixie/contract';
import { requireCaller } from '../memory/require-caller';
import type { APIContext } from '../types';
import { apiImplementer } from '../utils/api-implementer';
import { refuseFeature } from '../utils/require-feature';

interface FeatureOffInput {
  readonly data: { readonly feature: FeatureID };
}

interface RefuseErrors {
  readonly UNAUTHORIZED: () => Error;
  readonly FEATURE_OFF: (input: FeatureOffInput) => Error;
}

// The answers of the vault procedures while the vault is off: each one checks the session, then
// refuses. The vault module supplies the procedures of a nixie that has it on.
export function createVaultOffProcedures(context: APIContext) {
  const vault = apiImplementer.vault;

  const refuse = async (sessionToken: string | undefined, errors: RefuseErrors): Promise<never> => {
    await requireCaller(context, sessionToken, errors.UNAUTHORIZED);

    return refuseFeature('vault', errors.FEATURE_OFF);
  };

  return {
    add: vault.add.handler((options) => refuse(options.context.sessionToken, options.errors)),
    update: vault.update.handler((options) => refuse(options.context.sessionToken, options.errors)),
    forget: vault.forget.handler((options) => refuse(options.context.sessionToken, options.errors)),
    list: vault.list.handler((options) => refuse(options.context.sessionToken, options.errors)),
    reveal: vault.reveal.handler((options) => refuse(options.context.sessionToken, options.errors)),
    lock: vault.lock.handler((options) => refuse(options.context.sessionToken, options.errors)),
    unlock: vault.unlock.handler((options) => refuse(options.context.sessionToken, options.errors)),
    addLockPasskey: vault.addLockPasskey.handler((options) =>
      refuse(options.context.sessionToken, options.errors),
    ),
    setUpPasskey: vault.setUpPasskey.handler((options) =>
      refuse(options.context.sessionToken, options.errors),
    ),
    replaceRecoveryCode: vault.replaceRecoveryCode.handler((options) =>
      refuse(options.context.sessionToken, options.errors),
    ),
    groups: {
      list: vault.groups.list.handler((options) =>
        refuse(options.context.sessionToken, options.errors),
      ),
      add: vault.groups.add.handler((options) =>
        refuse(options.context.sessionToken, options.errors),
      ),
      remove: vault.groups.remove.handler((options) =>
        refuse(options.context.sessionToken, options.errors),
      ),
      setDefault: vault.groups.setDefault.handler((options) =>
        refuse(options.context.sessionToken, options.errors),
      ),
    },
  };
}
