import type { AnswerGuest, Guest, RuntimeSpec } from '@heynixie/sandbox';
import type { KeptKind, OpenOptions, OpenSandbox } from '../types.ts';
import { createSandbox } from './create-sandbox.ts';
import { removeSandbox } from './remove-sandbox.ts';
import type { SandboxLife } from './types.ts';

export interface KeptLife {
  readonly open: (key: string, options?: OpenOptions) => Promise<OpenSandbox>;

  // When each key this process opened was last closed, for the clean-up of what nobody uses.
  readonly readClosedAtMs: (key: string) => number | null;

  // Does the work in the key's turn, unless somebody has its sandbox open.
  readonly whileClosed: (key: string, work: () => Promise<void>) => Promise<void>;
}

// A sandbox that someone has open, and how many do.
interface Opened {
  readonly id: string;
  readonly guest: Guest;
  readonly isNew: boolean;
  count: number;
}

interface KeyState {
  opened: Opened | null;
  closedAtMs: number | null;

  // Opens, replacements and sleeps of one key take turns.
  turn: Promise<unknown>;
}

// One sandbox for each key, asleep while nobody has it open, and replaced when its image or a limit
// changed.
export function makeKeptSandboxes(
  life: SandboxLife,
  kind: KeptKind,
  name: string,
  spec: RuntimeSpec,
): KeptLife {
  const keys = new Map<string, KeyState>();

  const getKey = (key: string): KeyState => {
    const held = keys.get(key) ?? { opened: null, closedAtMs: null, turn: Promise.resolve() };

    keys.set(key, held);

    return held;
  };

  return {
    readClosedAtMs: (key) => keys.get(key)?.closedAtMs ?? null,
    whileClosed: (key, work) => {
      const state = getKey(key);

      return inTurn(state, () => (state.opened === null ? work() : Promise.resolve()));
    },
    open: async (key, options = {}) => {
      const state = getKey(key);

      const opened = await inTurn(state, async () => {
        options.signal?.throwIfAborted();

        // One given up while somebody had it open never serves another.
        const rows = await life.notes.readKeyRows(name, key);

        const current = rows.find((row) => row.state === 'ready') ?? null;

        if (state.opened !== null && state.opened.id === current?.id) {
          state.opened.count += 1;

          return state.opened;
        }

        const reply = kind.answer;

        const answer: AnswerGuest | null =
          reply === undefined ? null : (request) => reply(key, request);

        const fresh = { kind: name, key, spec, matters: kind.carryOver !== undefined };

        const ready = await readySandbox(life, {
          kind,
          current,
          answer,
          fresh,
          ...(options.signal === undefined ? {} : { signal: options.signal }),
        });

        life.live.add(ready.id);

        state.opened = { ...ready, count: 1 };

        return state.opened;
      });

      const closing: { done: Promise<void> | null } = { done: null };

      const leave = async (): Promise<void> => {
        await inTurn(state, () => closeOne(life, state, opened));

        options.signal?.removeEventListener('abort', close);
      };

      const close = (): Promise<void> => {
        closing.done ??= leave();

        return closing.done;
      };

      options.signal?.addEventListener('abort', close, { once: true });

      if (options.signal?.aborted === true) {
        await close();

        throw new Error('the wait for a sandbox was called off');
      }

      return { ...opened.guest, isNew: opened.isNew, close, [Symbol.asyncDispose]: close };
    },
  };
}

async function inTurn<T>(state: KeyState, work: () => Promise<T>): Promise<T> {
  const before = state.turn;
  const ended = Promise.withResolvers<void>();

  state.turn = ended.promise;

  await before;

  try {
    return await work();
  } finally {
    ended.resolve();
  }
}

interface ReadyRequest {
  readonly kind: KeptKind;
  readonly current: { readonly id: string; readonly spec: RuntimeSpec } | null;
  readonly answer: AnswerGuest | null;
  readonly fresh: Parameters<typeof createSandbox>[1];
  readonly signal?: AbortSignal;
}

async function readySandbox(
  life: SandboxLife,
  request: ReadyRequest,
): Promise<Omit<Opened, 'count'>> {
  const current = request.current;

  const old =
    current === null ? null : await life.runtime.open(current.id, current.spec, request.answer);

  if (current !== null && old !== null && Bun.deepEquals(current.spec, request.fresh.spec)) {
    return { id: current.id, guest: old, isNew: false };
  }

  const created = await createSandbox(life, request.fresh, request.answer, request.signal);

  const carryOver = request.kind.carryOver;
  const hasCarried = old !== null && carryOver !== undefined;

  try {
    if (hasCarried) {
      await carryOver(old, created.guest);
    }

    // Until this commits the old one stands, and after it the new one does.
    const isReady = await life.notes.ready(created.id, current?.id ?? null);

    if (!isReady) {
      throw new Error('the sandbox was given up while it was being made');
    }
  } catch (error) {
    await removeSandbox(life, created.id);

    if (current !== null) {
      await Promise.allSettled([life.runtime.sleep(current.id)]);
    }

    throw error;
  }

  if (current !== null) {
    await removeSandbox(life, current.id);
  }

  return { ...created, isNew: !hasCarried };
}

async function closeOne(life: SandboxLife, state: KeyState, opened: Opened): Promise<void> {
  opened.count -= 1;

  if (opened.count > 0) {
    return;
  }

  if (state.opened === opened) {
    state.opened = null;
    state.closedAtMs = life.clock.now();
  }

  try {
    await life.runtime.sleep(opened.id);
  } catch (error) {
    // It stays awake, which costs only memory.
    life.onFailure({ sandboxID: opened.id, doing: 'sleep', error });
  } finally {
    life.live.delete(opened.id);
  }
}
