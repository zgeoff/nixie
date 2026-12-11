import type { Harness, HarnessProfile } from '@heynixie/models';
import invariant from 'tiny-invariant';
import type { LoopHarness, LoopSettings } from '../types';
import type { AbandonedSandboxes } from '../utils/create-abandoned-sandboxes';

// the runner options that hold the loop step's settings
export interface LoopSettingsSource {
  readonly loop?: LoopSettings;
}

// The loop step's harness on a harness record with roles, and undefined on any other, whose runner
// runs its own guest's turn. The image limit is the profile's.
export function buildLoopHarness(
  harness: Pick<Harness, 'id' | 'roles'>,
  profile: HarnessProfile,
  options: LoopSettingsSource,
  abandoned: AbandonedSandboxes,
): LoopHarness | undefined {
  if (harness.roles === null) {
    return undefined;
  }

  invariant(options.loop, `the ${harness.id} harness runs the loop step, which needs its settings`);

  invariant(
    profile.harness === 'loop',
    `the loop step needs a loop profile, and got one on ${profile.harness}`,
  );

  return {
    ...options.loop,
    images: profile.images,
    removeSandbox: abandoned.remove,
    isSandboxAbandoned: abandoned.isAbandoned,
  };
}
