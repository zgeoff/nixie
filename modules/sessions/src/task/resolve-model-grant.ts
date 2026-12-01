import type { ResolvedProfile } from '@heynixie/models';
import { bindHarness, grantModelSecret } from '@heynixie/models';
import type { GrantSpec } from '@heynixie/sandbox';
import type { SandboxRunnerOptions } from './sandbox-runner-options';

export interface ModelGrantHolder {
  readonly options: SandboxRunnerOptions;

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
  const fingerprint = await readStoredFingerprint(runner, profile);

  const held = runner.grants.get(profile.profile.id);

  // A replaced stored key has a new fingerprint, so the step grants the new value.
  if (held !== undefined && held.fingerprint === fingerprint) {
    return held.grant;
  }

  const granted = createModelGrant(runner, profile);

  runner.grants.set(profile.profile.id, { fingerprint, grant: granted });

  return granted;
}

async function readStoredFingerprint(
  runner: ModelGrantHolder,
  profile: ResolvedProfile,
): Promise<string | null> {
  const credential = profile.credential;

  if (credential?.backend !== 'stored') {
    return null;
  }

  const stored = await runner.options.credentials.store.readStoredInfo();

  return stored.find((info) => info.name === credential.name)?.fingerprint ?? null;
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
