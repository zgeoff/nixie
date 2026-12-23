import type { Guest } from '@heynixie/sandbox';
import { RUNTIME_WAIT_MS } from '../../constants.ts';
import type { CarryOver } from '../../types.ts';
import { createSandbox } from '../create-sandbox.ts';
import type { CreatedSandbox } from '../create-sandbox.ts';
import { removeSandbox } from '../remove-sandbox.ts';
import { toLimitedGuest } from '../to-limited-guest.ts';
import type { SandboxLife } from '../types.ts';
import { waitWithin } from '../wait-within.ts';
import { writeFailure } from '../write-failure.ts';
import { removeWhenMade } from './remove-when-made.ts';
import { runInTurn } from './run-in-turn.ts';
import { sleepBeside } from './sleep-beside.ts';
import { sleepClosed } from './sleep-closed.ts';
import type { KeyHold, NotedSandbox } from './types.ts';
import { waitForAbort } from './wait-for-abort.ts';
import { wakeSandbox } from './wake-sandbox.ts';
import type { WakeRequest } from './wake-sandbox.ts';
import { writeSwitch } from './write-switch.ts';

export interface MoveRequest extends WakeRequest {
  readonly carryOver: CarryOver;
  readonly old: NotedSandbox;

  // Aborts for a stop and for a key given up.
  readonly signal: AbortSignal;
  readonly givenUp: AbortSignal;
  readonly stop: AbortSignal;

  // Lets go of those who wait to learn which sandbox is the key's own.
  readonly decide: () => void;
}

// Carries the old sandbox's files to a new one, which then takes its place asleep. It holds no turn
// but for the switch, so it never throws, and a failure leaves the old one in use.
export async function runMove(
  life: SandboxLife,
  hold: KeyHold,
  request: MoveRequest,
): Promise<void> {
  const old = request.old;
  const about = { sandboxID: old.id, kind: request.fresh.kind };
  const startedAtMs = life.clock.now();

  const held: { from: Guest | null; created: CreatedSandbox | null } = {
    from: null,
    created: null,
  };

  life.live.add(old.id);
  life.log('sandboxes.carry_over_started', about);

  try {
    held.from = await wakeSandbox(life, old, { ...request, isMove: true });

    // The runtime lost it, so the next open makes a new one.
    if (held.from === null) {
      life.live.delete(old.id);

      return;
    }

    held.created = await createSandbox(life, request.fresh, request.answer, {
      isMove: true,
      signal: request.signal,
      giveUp: (id, late) => {
        void removeWhenMade(life, id, late.creating);
      },
    });

    await runCopy(life, request, held.from, held.created.guest);
    await switchInTurn(life, hold, held.created.id, old.id);

    request.decide();

    life.log('sandboxes.carry_over_finished', {
      ...about,
      durationMs: life.clock.now() - startedAtMs,
    });

    await removeSandbox(life, old.id);
  } catch (error) {
    hold.hasFailedMove = true;

    // The next start's clean-up takes what a stop leaves.
    if (request.stop.aborted) {
      return;
    }

    if (!request.givenUp.aborted) {
      writeFailure(life, { ...about, doing: 'carry-over', error });
    }

    // The clean-up waits for this move before it destroys a given-up one, so nothing here holds it up.
    if (held.created !== null) {
      await waitForAbort(removeSandbox(life, held.created.id), request.givenUp);
    }

    if (held.from !== null && !request.givenUp.aborted) {
      await waitForAbort(sleepClosed(life, old.id), request.givenUp);
    }

    if (request.givenUp.aborted) {
      life.live.delete(old.id);
    }
  } finally {
    if (hold.move?.id === old.id) {
      hold.move = null;
    }

    request.decide();
  }
}

async function runCopy(
  life: SandboxLife,
  request: MoveRequest,
  from: Guest,
  to: Guest,
): Promise<void> {
  const limits = { clock: life.clock, signal: request.signal };

  const copying = Promise.try(() =>
    request.carryOver(toLimitedGuest(from, limits), toLimitedGuest(to, limits)),
  );

  const settled = Promise.allSettled([copying]);

  await waitForAbort(settled, request.signal);

  // The files may still be in use, so the sandboxes go once the copy has let go of them.
  if (request.givenUp.aborted) {
    await Promise.allSettled([
      waitWithin(settled, { clock: life.clock, limitMs: RUNTIME_WAIT_MS, signal: request.stop }),
    ]);
  }

  request.signal.throwIfAborted();

  await copying;
}

async function switchInTurn(
  life: SandboxLife,
  hold: KeyHold,
  id: string,
  replaces: string,
): Promise<void> {
  await runInTurn(hold, async () => {
    await writeSwitch(life, id, replaces);

    hold.move = null;
    hold.sleeping = { id, done: sleepBeside(life, hold, id) };
  });
}
