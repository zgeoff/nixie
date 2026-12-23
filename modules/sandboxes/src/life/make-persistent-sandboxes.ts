import type { AnswerGuest, RuntimeSpec } from '@heynixie/sandbox';
import { RUNTIME_WAIT_MS } from '../constants.ts';
import type { MovingAnswers, OpenSandbox, PersistentKind } from '../types.ts';
import { closeHeld } from './key/close-held.ts';
import { isSameSpec } from './key/is-same-spec.ts';
import { readySandbox } from './key/ready-sandbox.ts';
import { runInTurn } from './key/run-in-turn.ts';
import { runMove } from './key/run-move.ts';
import { sleepUnheld } from './key/sleep-unheld.ts';
import type { KeyHold, Move, NotedSandbox, Opened } from './key/types.ts';
import { waitForTurn } from './key/wait-for-turn.ts';
import { toEndableGuest } from './to-endable-guest.ts';
import type { SandboxLife } from './types.ts';
import { waitWithin } from './wait-within.ts';

// waits: the host doesn't hold the new image yet. settled: there is nothing to wait for.
export type CarryOverRound = 'waits' | 'settled';

interface HeldOpen {
  readonly signal: AbortSignal | undefined;
  readonly whenMoving: keyof MovingAnswers;
}

export interface PersistentLife {
  // Null only with whenMoving refuse, while the key's files move to a new image.
  readonly open: (key: string, options: HeldOpen) => Promise<OpenSandbox | null>;

  // When each key this process opened was last closed, for the clean-up of what nobody uses.
  readonly readClosedAtMs: (key: string) => number | null;

  // Does the work in the key's turn, unless somebody has its sandbox open, its files move or it is
  // still going to sleep.
  readonly whileClosed: (key: string, work: () => Promise<void>) => Promise<void>;

  // Moves the files of the key's sandbox to one of today's image, when it is on an older one, sleeps,
  // and the host holds the new image. It returns once the move ended, however it ended.
  readonly runCarryOver: (key: string, closing: AbortSignal) => Promise<CarryOverRound>;

  // Ends the move of the key's files, if one is under way, without waiting for it.
  readonly giveUpMove: (key: string) => void;

  // Ends the move away from the sandbox, if one is under way, and returns once it let go of both.
  readonly endCarryOver: (key: string, sandboxID: string) => Promise<void>;
}

// One sandbox for each key, asleep while nobody has it open. One whose image or limit changed is
// replaced: at the next open when its files don't matter, and else in the background, by a move.
export function makePersistentSandboxes(
  life: SandboxLife,
  kind: PersistentKind,
  name: string,
  spec: RuntimeSpec,
): PersistentLife {
  const keys = new Map<string, KeyHold>();

  const getKey = (key: string): KeyHold => {
    const held = keys.get(key) ?? {
      opened: null,
      closedAtMs: null,
      sleeping: null,
      move: null,
      hasFailedMove: false,
      turn: Promise.resolve(),
    };

    keys.set(key, held);

    return held;
  };

  const readCurrent = async (key: string): Promise<NotedSandbox | null> => {
    const rows = await life.notes.readKeyRows(name, key);

    return rows.find((row) => row.state === 'ready') ?? null;
  };

  const probeGivenUp = async (key: string, id: string): Promise<boolean> => {
    const rows = await life.notes.readKeyRows(name, key);

    return !rows.some((row) => row.id === id && row.state === 'ready');
  };

  const buildRequest = (key: string, hold: KeyHold, signal: AbortSignal | undefined) => {
    const reply = kind.answer;

    const answer: AnswerGuest | null =
      reply === undefined ? null : (request) => reply(key, request, null);

    return {
      answer,
      fresh: { kind: name, key, spec, matters: kind.carryOver !== null },
      sleepUnheld: (id: string, waking: Promise<unknown>) => {
        void sleepUnheld(life, hold, { id, waking });
      },
      ...(signal === undefined ? {} : { signal }),
    };
  };

  // The key's sandbox, awake and held once more, or null while its files move.
  const openInTurn = async (
    key: string,
    hold: KeyHold,
    signal: AbortSignal | undefined,
  ): Promise<Opened | null> => {
    // One given up while somebody had it open never serves another.
    const noted = await readCurrent(key);

    if (hold.move !== null && hold.move.id === noted?.id) {
      return null;
    }

    if (hold.opened !== null && hold.opened.id === noted?.id) {
      hold.opened.idle?.abort();
      hold.opened.idle = null;
      hold.opened.count += 1;

      return hold.opened;
    }

    const sleeping = hold.sleeping?.id === noted?.id ? hold.sleeping : null;

    // A wake beside a sleep could end with the sandbox asleep under its caller.
    if (sleeping !== null) {
      await waitWithin(sleeping.done, { clock: life.clock, limitMs: RUNTIME_WAIT_MS, signal });
    }

    // The key may be given up during that wait.
    const free = sleeping === null ? noted : await readCurrent(key);

    const ready = await readySandbox(life, {
      ...buildRequest(key, hold, signal),
      kind,
      noted: free,
    });

    life.live.add(ready.id);

    hold.opened = { ...ready, count: 1, idle: null };

    return hold.opened;
  };

  const openOnce = async (
    key: string,
    hold: KeyHold,
    options: HeldOpen,
  ): Promise<Opened | null> => {
    try {
      const opened = await runInTurn(
        hold,
        () => openInTurn(key, hold, options.signal),
        options.signal,
      );

      if (opened !== null) {
        life.health.recordOpened(name);
      }

      return opened;
    } catch (error) {
      if (options.signal?.aborted !== true) {
        life.health.recordFailed(name);
      }

      throw error;
    }
  };

  const openPastMove = async (
    key: string,
    hold: KeyHold,
    options: HeldOpen,
  ): Promise<Opened | null> => {
    let opened = await openOnce(key, hold, options);

    while (opened === null && options.whenMoving !== 'refuse') {
      await waitForTurn(hold.move?.decided ?? Promise.resolve(), options.signal);

      opened = await openOnce(key, hold, options);
    }

    return opened;
  };

  return {
    readClosedAtMs: (key) => keys.get(key)?.closedAtMs ?? null,
    whileClosed: (key, work) => {
      const hold = getKey(key);

      return runInTurn(hold, async () => {
        if (readIsFree(hold)) {
          await work();
        }
      });
    },
    giveUpMove: (key) => {
      keys.get(key)?.move?.end();
    },
    endCarryOver: async (key, sandboxID) => {
      const move = keys.get(key)?.move ?? null;

      if (move?.id === sandboxID) {
        move.end();

        await move.done;
      }
    },
    runCarryOver: async (key, closing) => {
      const hold = getKey(key);
      const carryOver = kind.carryOver;

      if (carryOver === null) {
        return 'settled';
      }

      const started = await runInTurn(hold, async (): Promise<Move | CarryOverRound> => {
        const old = await readCurrent(key);

        // While it is awake, a late write or an open page could be lost.
        const canMove =
          old !== null &&
          !old.isAwake &&
          !isSameSpec(old.spec, spec) &&
          readIsFree(hold) &&
          life.findKindIssue(name) === null &&
          !hold.hasFailedMove &&
          !life.lateSleeps.has(old.id);

        if (!canMove) {
          return 'settled';
        }

        if (!life.images.hasTaken(spec.image)) {
          return 'waits';
        }

        const givenUp = new AbortController();

        const decided = Promise.withResolvers<void>();
        const stop = AbortSignal.any([closing, life.stopping]);
        const signal = AbortSignal.any([givenUp.signal, stop]);

        const move: Move = {
          id: old.id,
          end: () => {
            givenUp.abort(new Error('the sandbox was given up while its files moved'));
          },
          decided: decided.promise,
          done: runMove(life, hold, {
            ...buildRequest(key, hold, signal),
            carryOver,
            old,
            signal,
            givenUp: givenUp.signal,
            stop,
            decide: decided.resolve,
          }),
        };

        hold.move = move;

        return move;
      });

      if (typeof started === 'string') {
        return started;
      }

      await started.done;

      return 'settled';
    },
    open: async (key, options) => {
      const hold = getKey(key);

      const opened = await openPastMove(key, hold, options);

      if (opened === null) {
        return null;
      }

      const closing: { done: Promise<void> | null } = { done: null };

      // Others may have the sandbox open, so a close ends this use of it and not the sandbox.
      const closed = new AbortController();

      const opening = options.signal === undefined ? [] : [options.signal];
      const ended = AbortSignal.any([closed.signal, ...opening]);

      const leave = async (): Promise<void> => {
        await runInTurn(hold, () =>
          closeHeld(life, hold, {
            opened,
            idleMs: kind.idleMs ?? 0,
            probeGivenUp: () => probeGivenUp(key, opened.id),
          }),
        );

        options.signal?.removeEventListener('abort', onAbort);
      };

      const close = (): Promise<void> => {
        closed.abort();

        closing.done ??= leave();

        return closing.done;
      };

      const onAbort = (): void => {
        void close();
      };

      options.signal?.addEventListener('abort', onAbort, { once: true });

      if (options.signal?.aborted === true) {
        await close();

        throw new Error('the wait for a sandbox was called off');
      }

      return {
        ...toEndableGuest(opened.guest, ended),
        sandboxID: opened.id,
        isNew: opened.isNew,
        close,
        [Symbol.asyncDispose]: close,
      };
    },
  };
}

function readIsFree(hold: KeyHold): boolean {
  return hold.opened === null && hold.sleeping === null && hold.move === null;
}
