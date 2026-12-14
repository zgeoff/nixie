import type { LoopSettings } from '@heynixie/sessions/runner';
import { startLoopGuest } from '@heynixie/sessions/runner';
import { findConversationClockMs } from '../conversation/find-conversation-clock-ms';
import type { DeploymentConfig } from '../deployment/deployment-config-schema';
import type { CrashHarness } from '../server/join-crash-harness';

type LoopHarnessSource = Pick<CrashHarness, 'loopGuest' | 'loopGuestArgv'> | undefined;

// What a runner needs to run the loop step, on any profile whose harness record has roles.
export function buildLoopSettings(
  config: Pick<DeploymentConfig, 'models' | 'erasure' | 'conversation' | 'reminders'>,
  harness: LoopHarnessSource,
): LoopSettings {
  return {
    startGuest: pickStartGuest(harness),
    conversationClockEnabled: findConversationClockMs(config) !== undefined,
    canSetReminder: config.reminders !== null,
    unansweredLimit: config.models.limits.unansweredRequests,
    expireAfterMs: config.erasure.expireAfterMs,
  };
}

// A test build whose crash harness scripts a loop guest answers each request from that guest, and
// one whose crash harness names the guest's bundle starts that bundle in the sandbox.
function pickStartGuest(harness: LoopHarnessSource): LoopSettings['startGuest'] {
  if (NIXIE_TEST_BUILD) {
    const scripted = harness?.loopGuest ?? null;
    const argv = harness?.loopGuestArgv ?? null;

    if (scripted !== null) {
      return scripted.startGuest;
    }

    if (argv !== null) {
      return (sandbox, command) => startLoopGuest(sandbox, { ...command, argv });
    }
  }

  return startLoopGuest;
}
