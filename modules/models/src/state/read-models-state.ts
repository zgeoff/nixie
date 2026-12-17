import type { ReadTx } from '@heynixie/kernel';
import type { SettingsIssue } from '@heynixie/settings';
import { pickReadProfile } from '../profiles/pick-read-profile.ts';
import { pickRoleProfile } from '../roles/pick-role-profile.ts';
import { modelsSettings } from '../settings/models-settings.ts';
import type {
  EffectiveProfile,
  ModelRole,
  ModelsOptions,
  ModelsScope,
  ModelsValues,
  ReadProfile,
  RouteProfile,
} from '../types.ts';

export interface ModelsState<Profile, Prices> {
  readonly values: ModelsValues;
  readonly version: number;
  readonly issues: readonly SettingsIssue[];
  readonly profiles: ReadonlyMap<string, ReadProfile<Profile, Prices>>;
  readonly effective: (role: ModelRole) => EffectiveProfile<Profile, Prices>;
}

// The stored settings, each profile as a request would run it, and the profile of each role.
export async function readModelsState<Profile extends RouteProfile, Prices>(
  tx: ReadTx<ModelsScope>,
  options: ModelsOptions<Profile, Prices>,
): Promise<ModelsState<Profile, Prices>> {
  const read = await modelsSettings.read(tx);

  const profiles = new Map(
    Object.entries(read.values.profiles).map(
      ([profileID, stored]) => [profileID, pickReadProfile(profileID, stored, options)] as const,
    ),
  );

  const damage =
    read.issues.length === 0
      ? null
      : `${read.issues.map((issue) => issue.message).join('; ')}. Every role runs unpriced on the deployment's own profile until you choose its profile again`;

  return {
    values: read.values,
    version: read.version,
    issues: read.issues,
    profiles,
    effective: (role) =>
      pickRoleProfile(role, {
        roles: read.values.roles,
        profiles,
        bootstrap: options.bootstrap,
        damage,
      }),
  };
}
