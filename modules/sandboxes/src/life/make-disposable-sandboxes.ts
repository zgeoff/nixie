import type { AnswerGuest, RuntimeSpec } from '@heynixie/sandbox';
import type { DisposableKind, DisposableSandboxes, OpenSandbox } from '../types.ts';
import { createSandbox } from './create-sandbox.ts';
import { createSlots } from './create-slots.ts';
import { removeSandbox } from './remove-sandbox.ts';
import type { SandboxLife } from './types.ts';

// Each open makes a sandbox of its own, which goes when it closes, however its use ended.
export function makeDisposableSandboxes(
  life: SandboxLife,
  kind: DisposableKind,
  name: string,
  spec: RuntimeSpec,
): DisposableSandboxes {
  const slots = createSlots(kind.slots ?? Number.POSITIVE_INFINITY);

  return {
    open: async (options = {}): Promise<OpenSandbox> => {
      const signal = options.signal;

      const release = await slots.take(signal);

      try {
        const created = await createSandbox(
          life,
          { kind: name, key: null, spec, matters: false },
          toAnswer(kind),
          signal,
        );

        const closing: { done: Promise<void> | null } = { done: null };

        const remove = async (): Promise<void> => {
          await removeSandbox(life, created.id);

          signal?.removeEventListener('abort', onAbort);
          release();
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
      } catch (error) {
        release();
        throw error;
      }
    },
  };
}

function toAnswer(kind: DisposableKind): AnswerGuest | null {
  const answer = kind.answer;

  return answer === undefined ? null : (request) => answer(null, request);
}
