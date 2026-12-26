import type { AnswerGuest, RuntimeSpec } from '@heynixie/sandbox';
import { DESTROY_RETRY_MS } from '../constants.ts';
import type { Opening } from '../opening/resolve-opening.ts';
import type { DisposableKind, OpenSandbox, OpenedNetwork } from '../types.ts';
import { createSandbox } from './create-sandbox.ts';
import { createSlots } from './create-slots.ts';
import { removeOnce } from './remove-once.ts';
import { toEndableGuest } from './to-endable-guest.ts';
import type { LateCreate, SandboxLife } from './types.ts';
import { waitWithin } from './wait-within.ts';

export interface DisposableLife {
  // Null only when every slot is taken and the kind refuses when full.
  readonly open: (opening: Opening) => Promise<OpenSandbox | null>;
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
  const slots = createSlots(kind.slots ?? Number.POSITIVE_INFINITY, life.stopping);

  return {
    open: async (opening) => {
      const signal = opening.signal;
      const release = kind.whenFull === 'refuse' ? slots.takeFree() : await slots.take(signal);

      if (release === null) {
        return null;
      }

      const late: LateState = { isTakenOver: false, isGivenUp: false, removing: null };

      const created = await createSandbox(
        life,
        { kind: name, key: null, spec, matters: false },
        toAnswer(kind, opening.opened),
        {
          signal,
          giveUp: (id, create) => {
            late.isTakenOver = true;
            late.isGivenUp = signal?.aborted === true || life.clock.now() >= create.limitEndsAtMs;
            late.removing = removeLate(life, id, release, create);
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

      return {
        ...toEndableGuest(created.guest, signal),
        sandboxID: created.id,
        isNew: true,
        close,
        [Symbol.asyncDispose]: close,
      };
    },
  };
}

function toAnswer(kind: DisposableKind, opened: OpenedNetwork | null): AnswerGuest | null {
  const answer = kind.answer;

  return answer === undefined ? null : (request) => answer(null, request, opened);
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

  // The guest may already run, while its create still waits to answer.
  life.runtime.cutOff(id);
  void releaseAtLimit(life, settled, release, late);

  await settled;
  await removeHeld(life, id, release);
}

// A create that settled by the limit leaves its slot to the removal, even one that settled at the
// very moment the limit ended.
async function releaseAtLimit(
  life: SandboxLife,
  settled: Promise<unknown>,
  release: () => void,
  late: LateCreate,
): Promise<void> {
  const waitMs = late.limitEndsAtMs - life.clock.now();

  if (waitMs > 0) {
    await Promise.allSettled([waitWithin(settled, { clock: life.clock, limitMs: waitMs })]);
  }

  if (late.readIsPending()) {
    release();
  }
}

// Destroys the sandbox, then frees its slot. One that would not go keeps its slot and stays live,
// while a retry every 60 s destroys it. A stop ends the retries with the slot still held, and the
// next start's clean-up takes what is left.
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

    release();
  }
}
