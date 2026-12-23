import type { AnswerGuest, Guest, RuntimeSpec } from '@heynixie/sandbox';
import { RUNTIME_WAIT_MS } from '../constants.ts';
import type { OpenOptions, OpenSandbox, PersistentKind } from '../types.ts';
import { RuntimeClosedError } from './create-runtime-gate.ts';
import { createSandbox } from './create-sandbox.ts';
import type { CreatedSandbox } from './create-sandbox.ts';
import { removeSandbox } from './remove-sandbox.ts';
import { sleepSandbox } from './sleep-sandbox.ts';
import { toEndableGuest } from './to-endable-guest.ts';
import type { SandboxLife } from './types.ts';
import { waitWithin } from './wait-within.ts';
import { watchAnswer } from './watch-answer.ts';
import { watchRuntime } from './watch-runtime.ts';
import { writeFailure } from './write-failure.ts';

export interface PersistentLife {
  readonly open: (key: string, options?: OpenOptions) => Promise<OpenSandbox>;

  // When each key this process opened was last closed, for the clean-up of what nobody uses.
  readonly readClosedAtMs: (key: string) => number | null;

  // Does the work in the key's turn, unless somebody has its sandbox open or it is still going to
  // sleep.
  readonly whileClosed: (key: string, work: () => Promise<void>) => Promise<void>;
}

// A sandbox that someone has open, and how many do.
interface Opened {
  readonly id: string;
  readonly guest: Guest;
  readonly isNew: boolean;
  count: number;
}

interface KeyHold {
  opened: Opened | null;
  closedAtMs: number | null;

  // A sleep still going after a wake or a replacement that failed. It holds no turn, so only an open
  // of the same sandbox waits for it.
  sleeping: { readonly id: string; readonly done: Promise<void> } | null;

  // Opens, replacements and closes of one key take turns.
  turn: Promise<unknown>;
}

interface NotedSandbox {
  readonly id: string;
  readonly spec: RuntimeSpec;
}

// One sandbox for each key, asleep while nobody has it open, and replaced when its image or a limit
// changed.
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

  return {
    readClosedAtMs: (key) => keys.get(key)?.closedAtMs ?? null,
    whileClosed: (key, work) => {
      const hold = getKey(key);

      return inTurn(hold, async () => {
        if (hold.opened === null && hold.sleeping === null) {
          await work();
        }
      });
    },
    open: async (key, options = {}) => {
      const hold = getKey(key);

      const opened = await inTurn(
        hold,
        async () => {
          // One given up while somebody had it open never serves another.
          const noted = await readCurrent(key);

          if (hold.opened !== null && hold.opened.id === noted?.id) {
            hold.opened.count += 1;

            return hold.opened;
          }

          const sleeping = hold.sleeping?.id === noted?.id ? hold.sleeping : null;

          // A wake beside a sleep could end with the sandbox asleep under its caller.
          if (sleeping !== null) {
            await waitWithin(sleeping.done, {
              clock: life.clock,
              limitMs: RUNTIME_WAIT_MS,
              signal: options.signal,
            });
          }

          // The key may be given up during that wait.
          const free = sleeping === null ? noted : await readCurrent(key);

          const current = await resolveUsable(life, kind, free, options.signal);

          const reply = kind.answer;

          const answer: AnswerGuest | null =
            reply === undefined ? null : (request) => reply(key, request);

          const fresh = { kind: name, key, spec, matters: kind.carryOver !== null };

          const ready = await readySandbox(life, {
            kind,
            current,
            answer,
            fresh,
            sleepUnheld: (id, waking) => {
              void sleepUnheld(life, hold, { id, waking });
            },
            ...(options.signal === undefined ? {} : { signal: options.signal }),
          });

          life.live.add(ready.id);

          hold.opened = { ...ready, count: 1 };

          return hold.opened;
        },
        options.signal,
      );

      const closing: { done: Promise<void> | null } = { done: null };

      const leave = async (): Promise<void> => {
        await inTurn(hold, () => closeOne(life, hold, opened, () => probeGivenUp(key, opened.id)));

        options.signal?.removeEventListener('abort', onAbort);
      };

      const close = (): Promise<void> => {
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
        ...toEndableGuest(opened.guest, options.signal),
        sandboxID: opened.id,
        isNew: opened.isNew,
        close,
        [Symbol.asyncDispose]: close,
      };
    },
  };
}

// A caller that gives up stops waiting at once, and the turns after it still wait for those before.
async function inTurn<T>(hold: KeyHold, work: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  const before = hold.turn;
  const ended = Promise.withResolvers<unknown>();

  hold.turn = ended.promise;

  try {
    await waitForTurn(before, signal);

    return await work();
  } finally {
    ended.resolve(before);
  }
}

async function waitForTurn(before: Promise<unknown>, signal?: AbortSignal): Promise<void> {
  const cut = Promise.withResolvers<void>();

  const onAbort = (): void => {
    cut.resolve();
  };

  signal?.addEventListener('abort', onAbort, { once: true });

  if (signal?.aborted === true) {
    onAbort();
  }

  await Promise.race([before, cut.promise]);

  signal?.removeEventListener('abort', onAbort);
  signal?.throwIfAborted();
}

// The sandbox to use, past a sleep that may still land on it. One with nothing to carry over is given
// up, and one whose files matter is waited for.
async function resolveUsable(
  life: SandboxLife,
  kind: PersistentKind,
  noted: NotedSandbox | null,
  signal?: AbortSignal,
): Promise<NotedSandbox | null> {
  const late = noted === null ? undefined : life.lateSleeps.get(noted.id);

  if (noted === null || late === undefined) {
    return noted;
  }

  if (kind.carryOver === null) {
    await life.notes.leaving(noted.id);

    return null;
  }

  await waitWithin(late, { clock: life.clock, limitMs: RUNTIME_WAIT_MS, signal });

  return noted;
}

interface ReadyRequest {
  readonly kind: PersistentKind;
  readonly current: NotedSandbox | null;
  readonly answer: AnswerGuest | null;
  readonly fresh: Parameters<typeof createSandbox>[1];

  // Takes over a sandbox that woke, or may still wake, and that this open leaves to nobody.
  readonly sleepUnheld: (id: string, waking: Promise<unknown>) => void;
  readonly signal?: AbortSignal;
}

async function readySandbox(
  life: SandboxLife,
  request: ReadyRequest,
): Promise<Omit<Opened, 'count'>> {
  const current = request.current;
  const old = current === null ? null : await wakeSandbox(life, current, request);

  if (current !== null && old !== null && isSameSpec(current.spec, request.fresh.spec)) {
    return { id: current.id, guest: old, isNew: false };
  }

  const carryOver = request.kind.carryOver;
  const hasCarried = old !== null && carryOver !== null;
  const made: { created: CreatedSandbox | null } = { created: null };

  try {
    made.created = await createSandbox(life, request.fresh, request.answer, {
      signal: request.signal,
      giveUp: (id, late) => {
        void removeLate(life, id, late.creating);
      },
    });

    if (hasCarried) {
      await waitWithin(carryOver(old, made.created.guest), {
        clock: life.clock,
        limitMs: RUNTIME_WAIT_MS,
        signal: request.signal,
      });
    }

    // Until this commits the old one stands, and after it the new one does.
    const isReady = await life.notes.ready(made.created.id, current?.id ?? null);

    if (!isReady) {
      throw new Error('the sandbox was given up while it was being made');
    }
  } catch (error) {
    // A create that failed removes what it began itself.
    if (made.created !== null) {
      await removeSandbox(life, made.created.id);
    }

    if (current !== null && old !== null) {
      request.sleepUnheld(current.id, Promise.resolve());
    }

    throw error;
  }

  const created = made.created;

  if (current !== null) {
    await removeSandbox(life, current.id);
  }

  return { ...created, isNew: !hasCarried };
}

async function wakeSandbox(
  life: SandboxLife,
  current: NotedSandbox,
  request: ReadyRequest,
): Promise<Guest | null> {
  const kind = request.fresh.kind;
  const answer = watchAnswer(life, { sandboxID: current.id, kind }, request.answer);
  const waking = life.runtime.open(current.id, current.spec, answer);

  void watchRuntime(life, { sandboxID: current.id, doing: 'wake', kind }, waking);

  try {
    const guest = await waitWithin(waking, {
      clock: life.clock,
      limitMs: RUNTIME_WAIT_MS,
      signal: request.signal,
    });

    if (guest !== null) {
      await life.notes.woken(current.id);
    }

    return guest;
  } catch (error) {
    // A runtime may wake the sandbox before the open fails, or after it was given up. One that was
    // never asked left it as it was.
    if (!(error instanceof RuntimeClosedError)) {
      request.sleepUnheld(current.id, waking);
    }

    throw error;
  }
}

// A stored spec comes back from JSON, so its keys may come in another order.
function isSameSpec(stored: RuntimeSpec, wanted: RuntimeSpec): boolean {
  const limits = ['vcpus', 'memoryMiB', 'diskMiB'] as const;

  return (
    stored.image === wanted.image &&
    limits.every((limit) => stored.limits[limit] === wanted.limits[limit]) &&
    toNetworkText(stored.network) === toNetworkText(wanted.network)
  );
}

function toNetworkText(network: RuntimeSpec['network']): string {
  return typeof network === 'string' ? network : JSON.stringify(network.hosts);
}

// A create that failed may still have left a sandbox behind, which goes once the create settles.
async function removeLate(life: SandboxLife, id: string, creating: Promise<Guest>): Promise<void> {
  await Promise.allSettled([creating]);

  await removeSandbox(life, id);
}

interface UnheldSandbox {
  readonly id: string;
  readonly waking: Promise<unknown>;
}

// Waits for the wake and the sleep outside the key's turn, so neither holds up an open of another
// sandbox, or a caller who gives up.
async function sleepUnheld(life: SandboxLife, hold: KeyHold, unheld: UnheldSandbox): Promise<void> {
  await Promise.allSettled([unheld.waking]);

  await inTurn(hold, () => {
    if (hold.opened?.id !== unheld.id) {
      hold.sleeping = { id: unheld.id, done: sleepBeside(life, hold, unheld.id) };
    }

    return Promise.resolve();
  });
}

async function sleepBeside(life: SandboxLife, hold: KeyHold, id: string): Promise<void> {
  await sleepClosed(life, id);

  hold.sleeping = null;
}

async function sleepClosed(life: SandboxLife, id: string): Promise<void> {
  try {
    await sleepSandbox(life, id);
  } catch (error) {
    // It stays awake, which costs only memory.
    writeFailure(life, { sandboxID: id, doing: 'sleep', error });
  } finally {
    life.live.delete(id);
  }
}

async function closeOne(
  life: SandboxLife,
  hold: KeyHold,
  opened: Opened,
  probeGivenUp: () => Promise<boolean>,
): Promise<void> {
  opened.count -= 1;

  if (opened.count > 0) {
    return;
  }

  if (hold.opened === opened) {
    hold.opened = null;
    hold.closedAtMs = life.clock.now();
  }

  const sleeping = sleepClosed(life, opened.id);

  const isGivenUp = await probeGivenUp();

  // The key's next open makes a sandbox of its own, so it never waits for the one given up, whose
  // runtime may hang.
  if (!isGivenUp) {
    await sleeping;
  }
}
