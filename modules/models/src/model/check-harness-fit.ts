import type { HarnessCapability, HarnessID } from '@heynixie/wire/guest';
import { harnessCapabilities } from '@heynixie/wire/guest';
import { harnessRoles } from '../role/harness-roles';
import { roleNeeds } from '../role/role-needs';
import type { ModelProfile, ModelRole } from '../types';

export interface HarnessFit {
  readonly fits: boolean;

  // the capabilities the role needs that the harness lacks; empty on a harness that names its roles
  readonly missing: readonly HarnessCapability[];
  readonly role: ModelRole;
}

// A harness that names its roles fits exactly those. Any other harness fits a role whose needs its
// capabilities cover.
export function checkHarnessFit(
  profile: Pick<ModelProfile, 'harness'>,
  role: ModelRole,
  capabilities: Readonly<Record<HarnessID, ReadonlySet<HarnessCapability>>> = harnessCapabilities,
): HarnessFit {
  const roles = harnessRoles[profile.harness];

  if (roles !== null) {
    return { fits: roles.has(role), missing: [], role };
  }

  const declared = capabilities[profile.harness];
  const missing = [...roleNeeds[role]].filter((need) => !declared.has(need));

  return { fits: missing.length === 0, missing, role };
}
