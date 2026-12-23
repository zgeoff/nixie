import { scheduleSleep } from './hold-awake';
import { moveOldSandboxes } from './move-old-sandboxes';
import { readySandbox } from './ready-sandbox';
import { takeTurn } from './take-turn';
import type { ComputerContext } from './types';

// Moves the disk with no caller waiting, when the probe still says so once the turn is free. One
// such move runs at a time, and the guest does not start.
export function startBackgroundMove(context: ComputerContext, probe: () => Promise<boolean>): void {
  const state = context.state;

  if (state.backgroundMove !== null || state.stopped.signal.aborted) {
    return;
  }

  state.backgroundMove = runBackgroundMove(context, probe);
}

async function runBackgroundMove(
  context: ComputerContext,
  probe: () => Promise<boolean>,
): Promise<void> {
  const state = context.state;

  try {
    const isNeeded = await probe();

    if (!isNeeded) {
      return;
    }

    state.moves.count += 1;

    try {
      await moveInTurn(context, probe);
    } finally {
      state.moves.count -= 1;
    }
  } catch (error) {
    context.options.logger('computer.move_failed', { reason: String(error) }, 'warn');
  } finally {
    state.backgroundMove = null;
  }
}

async function moveInTurn(context: ComputerContext, probe: () => Promise<boolean>): Promise<void> {
  const state = context.state;

  const release = await takeTurn(state, Number.POSITIVE_INFINITY, context.clock);

  state.idle?.abort();

  try {
    // a call ahead of this one may have moved the disk, or a reset may have removed it
    if (state.stopped.signal.aborted) {
      return;
    }

    const isStillNeeded = await probe();

    if (!isStillNeeded) {
      return;
    }

    const sandbox = await readySandbox(context);

    if (sandbox !== null) {
      await moveOldSandboxes(context, sandbox);
    }
  } finally {
    release?.();
    scheduleSleep(context);
  }
}
