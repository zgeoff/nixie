import type { EffectiveProfile, ModelRole, ReadProfile, StoredRoles } from '../types.ts';

export interface RoleSources<Profile, Prices> {
  readonly roles: StoredRoles;
  readonly profiles: ReadonlyMap<string, ReadProfile<Profile, Prices>>;
  readonly bootstrap: { readonly profile: Profile; readonly contextWindow: number } | null;

  // why the stored settings can't be trusted, or null
  readonly damage: string | null;
}

// The profile a role runs on: the task's choice, else the conversation's, else the deployment's.
// A role that names a broken profile never falls back. Damaged settings run every role unpriced
// on the deployment's profile, saying why.
export function pickRoleProfile<Profile, Prices>(
  role: ModelRole,
  sources: RoleSources<Profile, Prices>,
): EffectiveProfile<Profile, Prices> {
  const roles = sources.roles;
  const bootstrap = sources.bootstrap;

  if (sources.damage !== null) {
    return bootstrap === null
      ? { kind: 'invalid', issue: sources.damage }
      : {
          kind: 'set',
          from: 'fallback',
          profileID: null,
          ...bootstrap,
          prices: null,
          changedAtMs: null,
          issue: sources.damage,
        };
  }

  const named = role === 'task' ? (roles.task ?? roles.conversation) : roles.conversation;

  if (named === null) {
    return bootstrap === null
      ? { kind: 'none' }
      : {
          kind: 'set',
          from: 'bootstrap',
          profileID: null,
          ...bootstrap,
          prices: null,
          changedAtMs: roles.changedAtMs,
          issue: null,
        };
  }

  const read = sources.profiles.get(named) ?? null;
  const chosenBy = role === 'task' && roles.task === null ? 'conversation' : role;

  if (read === null) {
    return {
      kind: 'invalid',
      issue: `the ${chosenBy} role names the profile ${named}, which is not defined`,
    };
  }

  if (read.kind === 'invalid') {
    return { kind: 'invalid', issue: read.issue };
  }

  return {
    kind: 'set',
    from: 'stored',
    profileID: named,
    profile: read.profile,
    contextWindow: read.contextWindow,
    prices: read.prices,
    changedAtMs: Math.max(roles.changedAtMs ?? 0, read.changedAtMs),
    issue: null,
  };
}
