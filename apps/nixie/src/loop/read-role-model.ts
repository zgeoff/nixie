import type { ChosenModel, SendOut } from '@heynixie/agent';
import type { WiredRead } from '@heynixie/kernel';
import type { ProviderProfile } from '@heynixie/model-provider';
import type { RoleProfile } from '@heynixie/models';

export interface RoleModelOptions {
  // The role's effective profile, through the handle of the transaction it runs in.
  readonly readRole: (wired: WiredRead) => Promise<RoleProfile<ProviderProfile>>;

  // Sends with the profile's credential on the request, or null while it can't, such as once the
  // provider ended the sign-in.
  readonly sendFor: (wired: WiredRead, profile: ProviderProfile) => Promise<SendOut | null>;
}

// The model a role's next request goes to: its effective profile now, or null while the role has
// none or its credential can't be used, which leaves the turn waiting. The request goes out only while that profile is still the
// role's in the transaction that records its start, so it runs and is priced on one profile.
export async function readRoleModel(
  wired: WiredRead,
  options: RoleModelOptions,
): Promise<ChosenModel<ProviderProfile> | null> {
  const picked = await options.readRole(wired);

  const send = picked.kind === 'set' ? await options.sendFor(wired, picked.profile) : null;

  if (picked.kind !== 'set' || send === null) {
    return null;
  }

  const readIsCurrent = async (later: WiredRead) => {
    const current = await options.readRole(later);

    return isSameProfile(picked, current);
  };

  return {
    profile: picked.profile,
    send,
    contextWindow: picked.contextWindow,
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
