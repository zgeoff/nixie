import type { Clock } from '@heynixie/kernel';
import { HostSilentError } from '@heynixie/sandbox';
import type { SandboxRuntime } from '@heynixie/sandbox';
import { PING_LIMIT_MS } from '../constants.ts';
import type { HostState } from './create-host-state.ts';
import { toReason } from './to-reason.ts';
import { waitWithin } from './wait-within.ts';

// Asks the host whether it answers, and records what came. It throws when nothing came, or when the
// host answered that nixie can't use it.
export async function pingHost(
  state: HostState,
  runtime: Pick<SandboxRuntime, 'ping'>,
  clock: Clock,
): Promise<void> {
  const ended = new AbortController();

  const startedAtMs = clock.now();

  try {
    await waitWithin(
      Promise.try(() => runtime.ping(ended.signal)),
      { clock, limitMs: PING_LIMIT_MS },
    );
  } catch (error) {
    const isLate = clock.now() - startedAtMs >= PING_LIMIT_MS;

    const failure = isLate
      ? new HostSilentError('the sandbox host did not answer within 5 seconds', { cause: error })
      : error;

    state.recordSilence(toReason(failure));
    throw failure;
  } finally {
    ended.abort();
  }

  state.recordAnswer(clock.now());
}
