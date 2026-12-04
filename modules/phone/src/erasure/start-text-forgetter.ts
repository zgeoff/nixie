import type { ErasureHandle } from '@heynixie/log/erasure';
import type { RunningStep } from '@heynixie/tasks/task';
import { readRunningStep, waitForStepEnd } from '@heynixie/tasks/task';
import type { PhoneContext, TextForgetter } from '../types';
import type { TextErasureRequest } from './start-text-erasure';

export interface TextForgetterOptions {
  readonly context: Pick<PhoneContext, 'log' | 'clock'>;

  // the runner's handle for a text, or null before the runner starts
  readonly readHandle: () => ErasureHandle<TextErasureRequest> | null;

  // how long a failed finish waits on the clock before it runs again
  readonly retryMs: number;
}

// The forget that the assistant starts on one text. The text hides at once, and the rest of the
// erasure waits for the calling step to end, because the session cleanup aborts every turn in
// flight. A finish that fails runs again until it ends or the forgetter stops.
export function startTextForgetter(options: TextForgetterOptions): TextForgetter {
  const cleanups = new Map<string, Promise<void>>();
  const stopping = new AbortController();

  const finishOnce = async (
    handle: ErasureHandle<TextErasureRequest>,
    targetID: string,
    thread: string,
    step: RunningStep | null,
  ): Promise<boolean> => {
    try {
      if (step !== null) {
        await waitForStepEnd({
          context: options.context,
          readStep: async () => {
            const running = await readRunningStep(options.context, thread);

            return running?.stepKey === step.stepKey
              ? { ...running, generation: step.generation }
              : running;
          },
          step,
          stopping: stopping.signal,
        });
      }

      await handle.finish(targetID);

      return true;
    } catch {
      return false;
    }
  };

  const runFinish = async (
    handle: ErasureHandle<TextErasureRequest>,
    targetID: string,
    thread: string,
  ): Promise<void> => {
    const step = await readRunningStep(options.context, thread);

    try {
      while (!stopping.signal.aborted && !(await finishOnce(handle, targetID, thread, step))) {
        await options.context.clock.sleep(options.retryMs, stopping.signal);
      }
    } finally {
      cleanups.delete(targetID);
    }
  };

  return {
    forgetBeside: async (request) => {
      const handle = options.readHandle();

      if (handle === null) {
        return { status: 'unavailable' };
      }

      const begun = await handle.begin({ text: request.text }, { by: 'assistant' });

      if (begun.status === 'refused') {
        return { status: 'refused' };
      }

      cleanups.set(begun.target.targetID, runFinish(handle, begun.target.targetID, request.thread));

      return { status: 'begun', shortID: begun.shortID ?? request.text };
    },
    waitForForgets: async () => {
      await Promise.all(cleanups.values());
    },
    stop: async () => {
      stopping.abort();

      await Promise.all(cleanups.values());
    },
  };
}
