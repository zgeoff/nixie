import type { Harness } from '@heynixie/models';
import invariant from 'tiny-invariant';
import type { LoopHarness, LoopSettings } from '../types';

// the runner options that hold the loop step's settings
export interface LoopSettingsSource {
  readonly loop?: LoopSettings;
}

// The loop step's harness on a harness record with roles, and undefined on any other, whose runner
// runs its own guest's turn.
export function buildLoopHarness(
  harness: Pick<Harness, 'id' | 'roles'>,
  options: LoopSettingsSource,
  removeSandbox: LoopHarness['removeSandbox'],
): LoopHarness | undefined {
  if (harness.roles === null) {
    return undefined;
  }

  invariant(options.loop, `the ${harness.id} harness runs the loop step, which needs its settings`);

  return { ...options.loop, removeSandbox };
}
