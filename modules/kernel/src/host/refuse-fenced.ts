import type { WorkerFence } from './start-worker-loops.ts';

export const FENCE_CLOSED = 'the host stopped, so work that outlived the stop timeout cannot write';

export function refuseFenced(fence: WorkerFence): void {
  if (fence.isClosed()) {
    throw new Error(FENCE_CLOSED);
  }
}
