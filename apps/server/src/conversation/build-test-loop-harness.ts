import type { LoopHarness } from '@heynixie/sessions/runner';
import type { CrashHarness } from '../server/join-crash-harness';

// A test build whose crash harness scripts a loop guest runs the conversation on the loop step,
// with the harness's guest answering each request. Call it only inside a test-build guard.
export function buildTestLoopHarness(
  harness: CrashHarness | undefined,
  unansweredLimit: number,
): LoopHarness | undefined {
  const guest = harness?.loopGuest ?? null;

  if (guest === null) {
    return undefined;
  }

  return {
    startGuest: guest.startGuest,
    profile: {
      harness: 'loop',
      api: 'anthropic-messages',
      model: 'claude-test-1',
      baseURL: 'http://broker.test/anthropic',
      effort: 'medium',
      cacheLifetime: 'short',
      credential: { kind: 'api_key' },
    },
    unansweredLimit,
  };
}
