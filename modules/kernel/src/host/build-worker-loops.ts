import type { AnyFeature, HostPlan } from '../types.ts';
import { buildPortScope } from './bind-kits.ts';
import type { KitBindingDeps } from './bind-kits.ts';
import { buildFeatureReadTx } from './build-feature-read-tx.ts';
import { buildFeatureWriteTx } from './build-feature-write-tx.ts';
import type { OpenedKernel } from './open-kernel.ts';
import type { WorkerFence, WorkerLoop } from './start-worker-loops.ts';

const OPEN_FENCE: WorkerFence = {
  isClosed: () => false,
  close: () => {},
  hold: (work) => work(),
  isHeld: () => false,
  waitUntilFree: () => Promise.resolve(),
};

// The kernel's own due loop, named kernel.due, then each feature worker as <feature>.<worker>.
export function buildWorkerLoops(
  plan: HostPlan<readonly AnyFeature[]>,
  opened: OpenedKernel,
  deps: KitBindingDeps,
  fence: WorkerFence = OPEN_FENCE,
): WorkerLoop[] {
  return [
    buildDueLoop(opened, fence),
    ...plan.features.flatMap((feature) => buildFeatureLoops(feature, { opened, deps, fence })),
  ];
}

const KERNEL_DUE_EVERY_MS = 1000;

// Expires due questions and delivers due notices.
function buildDueLoop(opened: OpenedKernel, fence: WorkerFence): WorkerLoop {
  return {
    name: 'kernel.due',
    everyMs: KERNEL_DUE_EVERY_MS,
    pass: async (atMs) => {
      refuseFenced(fence);

      await fence.hold(() => opened.parts().questions.expireDue());

      refuseFenced(fence);

      await fence.hold(() =>
        opened.context.write((ktx) => opened.parts().notices.deliverDue(ktx, atMs)),
      );
    },
  };
}

const FENCE_CLOSED = 'the host stopped, so a pass that outlived the stop timeout cannot write';

function refuseFenced(fence: WorkerFence): void {
  if (fence.isClosed()) {
    throw new Error(FENCE_CLOSED);
  }
}

interface FeatureLoopParts {
  readonly opened: OpenedKernel;
  readonly deps: KitBindingDeps;
  readonly fence: WorkerFence;
}

function buildFeatureLoops(feature: AnyFeature, parts: FeatureLoopParts): WorkerLoop[] {
  return feature.workers.map((worker) => ({
    name: `${feature.name}.${worker.name}`,
    everyMs: worker.everyMs,
    pass: (atMs, signal) =>
      worker.pass({
        atMs,
        signal,
        write: (work) =>
          holdFenced(parts.fence, () =>
            parts.opened.context.store.withWriteTransaction((tx) =>
              work(buildFeatureWriteTx(tx, buildPortScope(feature.name, parts.deps))),
            ),
          ),
        read: (work) =>
          holdFenced(parts.fence, () =>
            parts.opened.context.store.withReadTransaction((tx) =>
              work(buildFeatureReadTx(tx, buildPortScope(feature.name, parts.deps))),
            ),
          ),
      }),
  }));
}

// A closed fence refuses through the returned promise, so a feature's write or read rejects as an
// async port does.
function holdFenced<T>(fence: WorkerFence, work: () => Promise<T>): Promise<T> {
  if (fence.isClosed()) {
    return Promise.reject(new Error(FENCE_CLOSED));
  }

  return fence.hold(work);
}
