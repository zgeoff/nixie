import type { AnswerGuest, RuntimeSpec } from '@heynixie/sandbox';
import { DESTROY_RETRY_MS } from '../constants.ts';
import type { DisposableKind, OpenOptions, OpenSandbox } from '../types.ts';
import { createSandbox } from './create-sandbox.ts';
import { createSlots } from './create-slots.ts';
import { removeSandbox } from './remove-sandbox.ts';
import type { SandboxLife } from './types.ts';

export interface DisposableLife {
  // Null only when every slot is taken and the kind refuses when full.
  readonly open: (options: OpenOptions) => Promise<OpenSandbox | null>;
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

      const created = await createSandbox(
        life,
        { kind: name, key: null, spec, matters: false },
        toAnswer(kind),
        signal,
      ).catch((error: unknown) => {
        release();
        throw error;
      });

      const closing: { done: Promise<void> | null } = { done: null };

      const remove = async (): Promise<void> => {
        const isGone = await removeSandbox(life, created.id);

        signal?.removeEventListener('abort', onAbort);

        if (isGone) {
          release();
        } else {
          void retryRemove(life, created.id, release);
        }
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

// A sandbox that would not go may still run and use the host, so it keeps its slot until a retry
// destroys it. A stop ends the retries, and the next start's clean-up takes what is left.
async function retryRemove(life: SandboxLife, id: string, release: () => void): Promise<void> {
  let isGone = false;

  while (!isGone && !life.stopping.aborted) {
    await life.clock.sleep(DESTROY_RETRY_MS, life.stopping);

    if (!life.stopping.aborted) {
      isGone = await removeSandbox(life, id);
    }
  }

  release();
}
