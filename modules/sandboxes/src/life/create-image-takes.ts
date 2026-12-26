import type { Clock } from '@heynixie/kernel';
import { HostSilentError } from '@heynixie/sandbox';
import { HOST_FIRST_WAIT_MS, IMAGE_LIMIT_MS, IMAGE_RETRY_MS } from '../constants.ts';
import type { SandboxFailure } from '../types.ts';
import type { HostState } from './create-host-state.ts';
import { toReason } from './to-reason.ts';
import type { LifeRuntime } from './types.ts';
import { waitWithin } from './wait-within.ts';
import { writeFailure } from './write-failure.ts';

export interface ImageTakesPlan {
  readonly images: readonly string[];
  readonly runtime: Pick<LifeRuntime, 'takeImage'>;
  readonly state: HostState;
  readonly clock: Clock;
  readonly onFailure: (failure: SandboxFailure) => void;

  // Ends every try, and the waits between them.
  readonly stopping: AbortSignal;
}

export interface ImageTakes {
  // Has the host take each image, beside the others, until it holds them all.
  readonly start: () => void;
  readonly hasTaken: (image: string) => boolean;

  // Waits until the host takes one more image, for limitMs at most.
  readonly waitForNext: (limitMs: number, signal: AbortSignal) => Promise<void>;

  // The images that the host refused when last asked.
  readonly listRefused: () => readonly string[];
}

export function createImageTakes(plan: ImageTakesPlan): ImageTakes {
  const taken = new Set<string>();

  // Each refused image, with the reason it was last refused for.
  const refused = new Map<string, string>();

  // Those who wait for the next image.
  const waiting = new Set<() => void>();

  const take = async (image: string): Promise<void> => {
    while (!taken.has(image) && !plan.stopping.aborted) {
      await plan.state.waitUntilReady(plan.stopping);

      if (plan.stopping.aborted) {
        return;
      }

      const waitMs = await tryOnce(image);

      if (waitMs !== null) {
        await plan.clock.sleep(waitMs, plan.stopping);
      }
    }
  };

  // How long to wait before the next try, or null once the host holds the image.
  const tryOnce = async (image: string): Promise<number | null> => {
    const ended = new AbortController();

    const signal = AbortSignal.any([ended.signal, plan.stopping]);

    try {
      await waitWithin(plan.runtime.takeImage(image, signal), {
        clock: plan.clock,
        limitMs: IMAGE_LIMIT_MS,
        signal: plan.stopping,
      });
    } catch (error) {
      if (plan.stopping.aborted || error instanceof HostSilentError) {
        return HOST_FIRST_WAIT_MS;
      }

      const reason = toReason(error);

      // The same refusal comes back each minute, so only a new one is told.
      if (refused.get(image) !== reason) {
        refused.set(image, reason);

        writeFailure(plan, { doing: 'take-image', image, error });
      }

      return IMAGE_RETRY_MS;
    } finally {
      ended.abort();
    }

    taken.add(image);
    refused.delete(image);

    for (const wake of waiting) {
      wake();
    }

    return null;
  };

  return {
    start: () => {
      for (const image of new Set(plan.images)) {
        void take(image);
      }
    },
    hasTaken: (image) => taken.has(image),
    waitForNext: async (limitMs, signal) => {
      const woken = new AbortController();

      const wake = (): void => {
        woken.abort();
      };

      waiting.add(wake);

      await plan.clock.sleep(limitMs, AbortSignal.any([woken.signal, signal, plan.stopping]));

      waiting.delete(wake);
    },
    listRefused: () => [...refused.keys()],
  };
}
