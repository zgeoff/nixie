import type { LoopSettings } from '@heynixie/sessions/runner';
import { startLoopGuest } from '@heynixie/sessions/runner';
import type { DeploymentConfig } from '../deployment/deployment-config-schema';
import type { CrashHarness } from '../server/join-crash-harness';

type LoopHarnessSource = Pick<CrashHarness, 'loopGuest'> | undefined;

// What a runner needs to run the loop step, on any profile whose harness record has roles.
export function buildLoopSettings(
  config: Pick<DeploymentConfig, 'models' | 'erasure'>,
  harness: LoopHarnessSource,
): LoopSettings {
  return {
    startGuest: pickStartGuest(harness),
    unansweredLimit: config.models.limits.unansweredRequests,
    expireAfterMs: config.erasure.expireAfterMs,
  };
}

// A test build whose crash harness scripts a loop guest answers each request from that guest, in
// place of the guest bundle in the sandbox.
function pickStartGuest(harness: LoopHarnessSource): LoopSettings['startGuest'] {
  if (NIXIE_TEST_BUILD) {
    return harness?.loopGuest?.startGuest ?? startLoopGuest;
  }

  return startLoopGuest;
}
