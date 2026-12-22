import type { ChosenModel } from '@heynixie/agent';
import type { WiredRead } from '@heynixie/kernel';
import type { ProviderProfile } from '@heynixie/model-provider';
import type { ModelRole, RoleProfile } from '@heynixie/models';

type ReadRole = (wired: WiredRead, role: ModelRole) => Promise<RoleProfile<ProviderProfile>>;

// The model a role's next request goes to: its effective profile now, or null while the role has
// none, which leaves the turn waiting. The request goes out only while that profile is still the
// role's in the transaction that records its start, so it runs and is priced on one profile.
export async function readRoleModel(
  readRole: ReadRole,
  wired: WiredRead,
  role: ModelRole,
): Promise<ChosenModel<ProviderProfile> | null> {
  const picked = await readRole(wired, role);

  if (picked.kind !== 'set') {
    return null;
  }

  const readIsCurrent = async (current: WiredRead): Promise<boolean> => {
    const now = await readRole(current, role);

    return isSameProfile(picked, now);
  };

  return {
    profile: picked.profile,
    contextWindow: picked.contextWindow,
    send: sendNothing,
    isCurrent: readIsCurrent,
  };
}

function isSameProfile(
  picked: Extract<RoleProfile<ProviderProfile>, { kind: 'set' }>,
  current: RoleProfile<ProviderProfile>,
): boolean {
  return (
    current.kind === 'set' &&
    current.from === picked.from &&
    current.profileID === picked.profileID &&
    current.changedAtMs === picked.changedAtMs
  );
}

// The model runs in a sandbox whose own broker adds the credential, so no harness sends from here.
function sendNothing(url: string): Promise<Response> {
  return Promise.reject(new Error(`a request leaves through the model's sandbox, never to ${url}`));
}
