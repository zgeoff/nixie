import type { AnswerGuest, Guest, RuntimeSpec } from '@heynixie/sandbox';
import { DESTROY_RETRY_MS } from '../constants.ts';
import type { DisposableKind, OpenOptions, OpenSandbox } from '../types.ts';
import { createSandbox } from './create-sandbox.ts';
import { createSlots } from './create-slots.ts';
import { removeOnce } from './remove-once.ts';
import type { SandboxLife } from './types.ts';
import { waitWithin } from './wait-within.ts';

export interface DisposableLife {
  // Null only when every slot is taken and the kind refuses when full.
  readonly open: (options: OpenOptions) => Promise<OpenSandbox | null>;
}

interface LateState {
  isTakenOver: boolean;

  // True when the caller's signal or the create's time limit ended the wait, not the create.
  isGivenUp: boolean;
  removing: Promise<void> | null;
}

// Each open makes a sandbox of its own, which goes when it closes, however its use ended.
export function makeDisposableSandboxes(
  life: SandboxLife,
  kind: DisposableKind,
  name: string,
  spec: RuntimeSpec,
): DisposableLife {
  const slots = createSlots(kind.slots ?? Number.POSITIVE_INFINITY);

  return {
    open: async (options) => {
      const signal = options.signal;
      const release = kind.whenFull === 'refuse' ? slots.takeFree() : await slots.take(signal);

      if (release === null) {
        return null;
      }

      const late: LateState = { isTakenOver: false, isGivenUp: false, removing: null };

      const created = await createSandbox(
        life,
        { kind: name, key: null, spec, matters: false },
        toAnswer(kind),
        {
          signal,
          giveUp: (id, creating, limitEndsAtMs) => {
            late.isTakenOver = true;
            late.isGivenUp = signal?.aborted === true || life.clock.now() >= limitEndsAtMs;
            late.removing = removeLate(life, id, release, { creating, limitEndsAtMs });
          },
        },
      ).catch(async (error: unknown) => {
        // Nothing was noted, so nothing holds the slot.
        if (!late.isTakenOver) {
          release();
        }

        // A create that failed on its own is destroyed first, so its slot is free when the caller
        // hears of the failure, unless the destroy failed too.
        if (!late.isGivenUp) {
          await Promise.allSettled([late.removing]);
        }

        throw error;
      });

      const closing: { done: Promise<void> | null } = { done: null };

      const remove = async (): Promise<void> => {
        await removeHeld(life, created.id, release);

        signal?.removeEventListener('abort', onAbort);
      };

      const close = (): Promise<void> => {
        closing.done ??= remove();

        return closing.done;
      };

      const onAbort = (): void => {
        void close();
      };

      signal?.addEventListener('abort', onAbort, { once: true });

      // It may have aborted as the sandbox arrived.
      if (signal?.aborted === true) {
        await close();

        throw new Error('the wait for a sandbox was called off');
      }

      return { ...created.guest, isNew: true, close, [Symbol.asyncDispose]: close };
    },
  };
}

function toAnswer(kind: DisposableKind): AnswerGuest | null {
  const answer = kind.answer;

  return answer === undefined ? null : (request) => answer(null, request);
}

interface LateCreate {
  readonly creating: Promise<Guest>;
  readonly limitEndsAtMs: number;
}

// A create that failed or was given up may have made a sandbox, so it holds the slot until the
// sandbox is gone, through a failed destroy's retries. Only a create that never answers frees it
// early, when the runtime's time limit for it ends, and its sandbox goes all the same.
async function removeLate(
  life: SandboxLife,
  id: string,
  release: () => void,
  late: LateCreate,
): Promise<void> {
  const settled = Promise.allSettled([late.creating]);

  void releaseAtLimit(life, settled, release, late.limitEndsAtMs);

  await settled;
  await removeHeld(life, id, release);
}

async function releaseAtLimit(
  life: SandboxLife,
  settled: Promise<unknown>,
  release: () => void,
  limitEndsAtMs: number,
): Promise<void> {
  const waitMs = limitEndsAtMs - life.clock.now();

  if (waitMs <= 0) {
    release();

    return;
  }

  const [wait] = await Promise.allSettled([
    waitWithin(settled, { clock: life.clock, limitMs: waitMs }),
  ]);

  if (wait.status === 'rejected') {
    release();
  }
}

// Destroys the sandbox, then frees its slot. One that would not go may still run and use the host,
// so it keeps its slot, and stays live so that no clean-up takes it, while a retry every 60 s
// destroys it. A stop ends the retries, and the next start's clean-up takes what is left.
async function removeHeld(life: SandboxLife, id: string, release: () => void): Promise<void> {
  const isGone = await removeOnce(life, id);

  if (isGone) {
    life.live.delete(id);

    release();
  } else {
    void retryRemove(life, id, release);
  }
}

async function retryRemove(life: SandboxLife, id: string, release: () => void): Promise<void> {
  let isGone = false;

  while (!isGone && !life.stopping.aborted) {
    await life.clock.sleep(DESTROY_RETRY_MS, life.stopping);

    if (!life.stopping.aborted) {
      isGone = await removeOnce(life, id);
    }
  }

  if (isGone) {
    life.live.delete(id);
  }

  release();
}
