import type { HarnessProfile } from '@heynixie/models';
import invariant from 'tiny-invariant';
import type { LoopHarness, LoopSettings } from '../types';
import type { AbandonedSandboxes } from '../utils/create-abandoned-sandboxes';

// the runner options that hold the loop step's settings
export interface LoopSettingsSource {
  readonly loop?: LoopSettings;
}

export function buildLoopHarness(
  profile: HarnessProfile,
  options: LoopSettingsSource,
  abandoned: AbandonedSandboxes,
): LoopHarness {
  invariant(options.loop, 'the loop harness runs the loop step, which needs its settings');

  return {
    ...options.loop,
    images: profile.images,
    removeSandbox: abandoned.remove,
    isSandboxAbandoned: abandoned.isAbandoned,
  };
}
