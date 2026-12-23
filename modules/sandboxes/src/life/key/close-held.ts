import type { SandboxLife } from '../types.ts';
import { runInTurn } from './run-in-turn.ts';
import { sleepClosed } from './sleep-closed.ts';
import type { KeyHold, Opened } from './types.ts';

interface CloseRequest {
  readonly opened: Opened;
  readonly idleMs: number;
  readonly probeGivenUp: () => Promise<boolean>;
}

// Lets go of a sandbox once. The last to let go puts it to sleep, at once or after the idle time.
export async function closeHeld(
  life: SandboxLife,
  hold: KeyHold,
  request: CloseRequest,
): Promise<void> {
  const opened = request.opened;

  opened.count -= 1;

  if (opened.count > 0) {
    return;
  }

  const isHeld = hold.opened === opened;

  if (isHeld) {
    hold.closedAtMs = life.clock.now();
    hold.hasFailedMove = false;
  }

  const isGivenUp = await request.probeGivenUp();

  if (isHeld && !isGivenUp && request.idleMs > 0) {
    opened.idle = new AbortController();

    void sleepIdle(life, hold, opened, request.idleMs);

    return;
  }

  if (isHeld) {
    hold.opened = null;
  }

  const sleeping = sleepClosed(life, opened.id);

  // The key's next open makes a sandbox of its own, so it never waits for the one given up, whose
  // runtime may hang.
  if (!isGivenUp) {
    await sleeping;
  }
}

// A stop leaves it awake, and the next start's clean-up puts it to sleep.
async function sleepIdle(
  life: SandboxLife,
  hold: KeyHold,
  opened: Opened,
  idleMs: number,
): Promise<void> {
  const idle = opened.idle;

  if (idle === null) {
    return;
  }

  await life.clock.sleep(idleMs, AbortSignal.any([idle.signal, life.stopping]));

  if (life.stopping.aborted) {
    return;
  }

  await runInTurn(hold, async () => {
    if (opened.idle !== idle) {
      return;
    }

    if (hold.opened === opened) {
      hold.opened = null;
    }

    await sleepClosed(life, opened.id);
  });
}
