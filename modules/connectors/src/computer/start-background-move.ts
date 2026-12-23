import { scheduleSleep } from './hold-awake';
import { moveOldSandboxes } from './move-old-sandboxes';
import { readySandbox } from './ready-sandbox';
import { takeTurn } from './take-turn';
import type { ComputerContext } from './types';

// Moves the disk with no caller waiting, when the probe still says so once the turn is free. A
// caller starts it for a move it has found, and the move counts as running at once. One such move
// runs at a time, the guest does not start, and the promise resolves when the move ends.
export async function startBackgroundMove(
  context: ComputerContext,
  probe: () => Promise<boolean>,
): Promise<void> {
  const state = context.state;

  if (state.stopped.signal.aborted) {
    return;
  }

  state.backgroundMove ??= runBackgroundMove(context, probe);

  await state.backgroundMove;
}

async function runBackgroundMove(
  context: ComputerContext,
  probe: () => Promise<boolean>,
): Promise<void> {
  const state = context.state;

  state.moves.count += 1;

  try {
    await moveInTurn(context, probe);
  } catch (error) {
    context.options.logger('computer.move_failed', { reason: String(error) }, 'warn');
  } finally {
    state.moves.count -= 1;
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
