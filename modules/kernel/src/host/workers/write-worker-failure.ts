import type { KernelContext } from '../../kernel-parts.ts';
import type { WorkerFailure } from '../start-worker-loops.ts';

// Records each failed round as its own subject: the worker's name in clear, the reason sealed.
export async function writeWorkerFailure(
  context: KernelContext,
  failure: WorkerFailure,
): Promise<void> {
  await context.write((ktx) =>
    ktx.append({
      kind: 'kernel.worker-failed',
      subject: { type: 'kernel.worker', id: ktx.newID() },
      clear: { worker: failure.worker },
      payload: { reason: ktx.scrubText(failure.reason) },
    }),
  );
}
