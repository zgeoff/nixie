import type { Clock } from '@heynixie/kernel';
import { CODE_RUN_LIMITS } from '../constants.ts';
import type { CodeSandbox } from '../types.ts';
import { waitWithinLimit } from './wait-within-limit.ts';

export interface CodeRunCleanup {
  readonly clock: Clock;

  // frees the call's slot; calling it again does nothing
  readonly release: () => void;

  // when the call stops retrying a destroy and frees its slot anyway
  readonly endsAtMs: number;
}

// Destroys the sandbox, then frees the call's slot. The sandbox holds plain copies of the inputs
// and outputs, so a failed destroy comes back every 60 s, holding the slot, until the cleanup
// ends. Never throws, and returns after the first attempt.
export async function destroyCodeSandbox(
  cleanup: CodeRunCleanup,
  sandbox: CodeSandbox,
): Promise<void> {
  const isDestroyed = await tryDestroy(cleanup.clock, sandbox);

  if (isDestroyed) {
    cleanup.release();

    return;
  }

  void retryDestroy(cleanup, sandbox);
}

async function tryDestroy(clock: Clock, sandbox: CodeSandbox): Promise<boolean> {
  const destroyed = await waitWithinLimit(
    sandbox.destroy(),
    clock,
    clock.now() + CODE_RUN_LIMITS.destroyRetryMs,
  );

  return destroyed.kind === 'settled';
}

async function retryDestroy(cleanup: CodeRunCleanup, sandbox: CodeSandbox): Promise<void> {
  const never = new AbortController().signal;

  let isDestroyed = false;

  while (!isDestroyed && cleanup.clock.now() + CODE_RUN_LIMITS.destroyRetryMs <= cleanup.endsAtMs) {
    await cleanup.clock.sleep(CODE_RUN_LIMITS.destroyRetryMs, never);

    isDestroyed = await tryDestroy(cleanup.clock, sandbox);
  }

  cleanup.release();
}
