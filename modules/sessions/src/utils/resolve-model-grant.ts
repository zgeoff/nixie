import type { ModelCredentials, ResolvedProfile } from '@heynixie/models';
import { bindHarness, grantModelSecret, readStoredFingerprint } from '@heynixie/models';
import type { GrantSpec, SandboxAdapter } from '@heynixie/sandbox';

export interface ModelGrantHolder {
  readonly options: {
    readonly credentials: Pick<ModelCredentials, 'store'>;
    readonly sandboxes: Pick<SandboxAdapter, 'probeSecret' | 'addSecret'>;
  };

  // a grant by profile ID, with the fingerprint of the stored key it was made from, null for a
  // profile that names no stored key
  readonly grants: Map<
    string,
    { readonly fingerprint: string | null; readonly grant: Promise<GrantSpec> }
  >;
}

export async function resolveModelGrant(
  runner: ModelGrantHolder,
  profile: ResolvedProfile,
): Promise<GrantSpec> {
  const fingerprint = await readStoredFingerprint(runner.options.credentials.store, profile);

  const held = runner.grants.get(profile.profile.id);

  // A replaced stored key has a new fingerprint, so the step grants the new value.
  if (held !== undefined && held.fingerprint === fingerprint) {
    return held.grant;
  }

  const granted = createModelGrant(runner, profile);

  runner.grants.set(profile.profile.id, { fingerprint, grant: granted });

  return granted;
}

// A failed add leaves no grant behind, so the next step that needs the profile tries again.
async function createModelGrant(
  runner: ModelGrantHolder,
  profile: ResolvedProfile,
): Promise<GrantSpec> {
  const harness = bindHarness(profile.profile);

  try {
    const secret = await grantModelSecret(profile, harness, {
      store: runner.options.credentials.store,
      sandboxes: runner.options.sandboxes,
    });

    return harness.buildGrant(secret);
  } catch (error) {
    runner.grants.delete(profile.profile.id);
    throw error;
  }
}
