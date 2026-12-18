import type { SendOut } from '@heynixie/agent';
import type { WiredRead } from '@heynixie/kernel';
import type { ChosenModel } from '@heynixie/model-loop';
import type { ProviderProfile } from '@heynixie/model-provider';
import type { RoleProfile } from '@heynixie/models';

export interface RoleModelOptions {
  // The role's effective profile, through the handle of the transaction it runs in.
  readonly readRole: (wired: WiredRead) => Promise<RoleProfile<ProviderProfile>>;

  // Runs a read outside any transaction the loop holds.
  readonly runRead: <T>(work: (wired: WiredRead) => Promise<T>) => Promise<T>;

  // Sends with the profile's credential on the request.
  readonly sendFor: (profile: ProviderProfile) => SendOut;
}

// The model a role's next request goes to: its effective profile now, or null while the role has
// none, which leaves the turn waiting. The request goes out only while that profile is still the
// role's in the transaction that records its start, so it runs and is priced on one profile.
export async function readRoleModel(
  options: RoleModelOptions,
): Promise<ChosenModel<ProviderProfile> | null> {
  const picked = await options.runRead(options.readRole);

  if (picked.kind !== 'set') {
    return null;
  }

  const readIsCurrent = async (wired: WiredRead) => {
    const current = await options.readRole(wired);

    return isSameProfile(picked, current);
  };

  return {
    profile: picked.profile,
    send: options.sendFor(picked.profile),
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
