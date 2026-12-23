import type { ChosenModel } from '@heynixie/agent';
import type { Reach, WiredRead } from '@heynixie/kernel';
import type { ProviderProfile } from '@heynixie/model-provider';
import type { ModelRole, RoleProfile } from '@heynixie/models';

interface RoleModelSource {
  readonly readRole: (wired: WiredRead, role: ModelRole) => Promise<RoleProfile<ProviderProfile>>;

  // Sends to the deployment's one provider, whose address every profile shares.
  readonly send: ChosenModel<ProviderProfile>['send'];

  // Where the requests of a profile go.
  readonly pickReach: (profile: ProviderProfile) => Reach;
}

// The model a role's next request goes to: its effective profile now, or null while the role has
// none, which leaves the turn waiting. The request goes out only while that profile is still the
// role's in the transaction that records its start, so it runs and is priced on one profile.
export async function readRoleModel(
  source: RoleModelSource,
  wired: WiredRead,
  role: ModelRole,
): Promise<ChosenModel<ProviderProfile> | null> {
  const picked = await source.readRole(wired, role);

  if (picked.kind !== 'set') {
    return null;
  }

  const readIsCurrent = async (current: WiredRead): Promise<boolean> => {
    const now = await source.readRole(current, role);

    return isSameProfile(picked, now);
  };

  return {
    profile: picked.profile,
    model: picked.profile.model,
    contextWindow: picked.contextWindow,
    reaches: [source.pickReach(picked.profile)],
    send: source.send,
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
