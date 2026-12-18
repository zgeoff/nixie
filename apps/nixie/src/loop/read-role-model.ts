import type { ChosenModel } from '@heynixie/agent';
import type { WiredRead } from '@heynixie/kernel';
import type { ProviderProfile } from '@heynixie/model-provider';
import type { RoleModel } from '@heynixie/models';

export type ReadRole = (wired: WiredRead) => Promise<RoleModel<ProviderProfile>>;

// The model a role's next request goes to, or null while it waits, such as for a provider that isn't
// connected. The request goes out only while the role still runs on that model in the transaction that
// records its start, so it runs and is priced on one model.
export async function readRoleModel(
  wired: WiredRead,
  readRole: ReadRole,
): Promise<ChosenModel<ProviderProfile> | null> {
  const picked = await readRole(wired);

  if (picked.kind === 'waiting') {
    return null;
  }

  const readIsCurrent = async (later: WiredRead): Promise<boolean> => {
    const current = await readRole(later);

    return (
      current.kind === 'set' &&
      current.changedAtMs === picked.changedAtMs &&
      Bun.deepEquals(current.choice, picked.choice)
    );
  };

  return {
    profile: picked.profile,
    send: picked.send,
    contextWindow: picked.contextWindow,
    isCurrent: readIsCurrent,
  };
}
