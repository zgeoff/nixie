import { systemActor } from '../authoring/system-actor.ts';
import type { KernelContext } from '../kernel-parts.ts';
import type { ActionResult, AnyFeature, HostPlan } from '../types.ts';
import { buildPortScope } from './bind-kits.ts';
import type { KitBindingDeps } from './bind-kits.ts';
import { buildFeatureReadTx } from './build-feature-read-tx.ts';
import { buildFeatureWriteTx } from './build-feature-write-tx.ts';
import { buildResultExpiryLoop } from './build-result-expiry-loop.ts';
import type { NamedService } from './create-host.ts';
import type { OpenedKernel } from './open-kernel.ts';
import { FENCE_CLOSED, refuseFenced } from './refuse-fenced.ts';
import type { WorkerFence, WorkerLoop } from './start-worker-loops.ts';

const OPEN_FENCE: WorkerFence = {
  isClosed: () => false,
  close: () => {},
  hold: (work) => work(),
  isHeld: () => false,
  waitUntilFree: () => Promise.resolve(),
};

interface LoopOptions {
  readonly fence?: WorkerFence;
  readonly services?: readonly NamedService[];
}

// The kernel's own due loop, named kernel.due, then each feature worker as <feature>.<worker>.
export function buildWorkerLoops(
  plan: HostPlan<readonly AnyFeature[]>,
  opened: OpenedKernel,
  deps: KitBindingDeps,
  options: LoopOptions = {},
): WorkerLoop[] {
  const fence = options.fence ?? OPEN_FENCE;
  const services = options.services ?? [];

  return [
    buildDueLoop(opened, fence),
    ...(plan.resultsKeptMs === undefined
      ? []
      : [buildResultExpiryLoop(opened.context, fence, plan.resultsKeptMs)]),
    ...plan.features.flatMap((feature) => buildFeatureLoops(feature, { opened, deps, fence })),
    ...services.flatMap((service) =>
      buildFeatureLoops(
        { name: service.name, workers: service.running.workers ?? [] },
        { opened, deps, fence },
      ),
    ),
  ];
}

const KERNEL_DUE_LOOP = 'kernel.due';

// A commit or a due time wakes the loop, so its interval only catches a wake that got lost.
const KERNEL_DUE_EVERY_MS = 60_000;
const KERNEL_DUE_BACK_OFF_MS = 1000;

// Expires due questions and delivers due notices, then returns when the next of either falls due.
function buildDueLoop(opened: OpenedKernel, fence: WorkerFence): WorkerLoop {
  const write: KernelContext['write'] = (work) =>
    opened.context.write((ktx) => {
      opened.wakes.claim(ktx.tx, KERNEL_DUE_LOOP);

      return work(ktx);
    });

  return {
    name: KERNEL_DUE_LOOP,
    everyMs: KERNEL_DUE_EVERY_MS,
    backOffMs: KERNEL_DUE_BACK_OFF_MS,
    wakesOnCommit: true,
    work: async (atMs) => {
      const areas = opened.parts();

      refuseFenced(fence);

      await fence.hold(() => areas.questions.expireDue(write));

      refuseFenced(fence);

      await fence.hold(() => areas.questions.runKept(write));

      refuseFenced(fence);

      return fence.hold(() =>
        write(async (ktx) => {
          await areas.notices.deliverDue(ktx, atMs);

          const expiryAtMs = await areas.questions.readNextExpiryAtMs(ktx);
          const noticeAtMs = await areas.notices.readNextAttemptAtMs(ktx);

          return { nextAtMs: pickEarliestMs(expiryAtMs, noticeAtMs) };
        }),
      );
    },
  };
}

function pickEarliestMs(firstMs: number | null, secondMs: number | null): number | null {
  if (firstMs === null || secondMs === null) {
    return firstMs ?? secondMs;
  }

  return Math.min(firstMs, secondMs);
}

interface FeatureLoopParts {
  readonly opened: OpenedKernel;
  readonly deps: KitBindingDeps;
  readonly fence: WorkerFence;
}

function buildFeatureLoops(
  feature: Pick<AnyFeature, 'name' | 'workers'>,
  parts: FeatureLoopParts,
): WorkerLoop[] {
  return feature.workers.map((worker) => {
    const name = `${feature.name}.${worker.name}`;

    return {
      name,
      everyMs: worker.everyMs,
      ...(worker.backOffMs === undefined ? {} : { backOffMs: worker.backOffMs }),
      ...(worker.wakesOnCommit === undefined ? {} : { wakesOnCommit: worker.wakesOnCommit }),
      ...(worker.batchesWakes === undefined ? {} : { batchesWakes: worker.batchesWakes }),
      work: (atMs, signal) => {
        if (worker.runsWhileHeld !== true && parts.opened.context.allHeld.isHeld) {
          return Promise.resolve({ nextAtMs: null, isWaiting: true });
        }

        return worker.work({
          atMs,
          signal,
          act: (operation, input) =>
            runOwnAction(feature.name, parts, { operation, input, signal }),
          write: (work) =>
            holdFenced(parts.fence, () =>
              parts.opened.context.store.withWriteTransaction((tx) => {
                parts.opened.wakes.claim(tx, name);

                return work(buildFeatureWriteTx(tx, buildPortScope(feature.name, parts.deps)));
              }),
            ),
          read: (work) =>
            holdFenced(parts.fence, () =>
              parts.opened.context.store.withReadTransaction((tx) =>
                work(buildFeatureReadTx(tx, buildPortScope(feature.name, parts.deps))),
              ),
            ),
        });
      },
    };
  });
}

interface OwnAction {
  readonly operation: string;
  readonly input: unknown;
  readonly signal: AbortSignal;
}

// Acts as the feature, only through its own operations. The rules judge it as they judge any actor.
function runOwnAction(
  feature: string,
  parts: FeatureLoopParts,
  own: OwnAction,
): Promise<ActionResult> {
  refuseFenced(parts.fence);

  if (parts.opened.context.operations.get(own.operation)?.feature !== feature) {
    return Promise.resolve({ kind: 'unreachable', operation: own.operation });
  }

  return parts.opened.actions.act({
    actor: systemActor(feature),
    cause: [],
    operation: own.operation,
    isOffered: true,
    input: own.input,
    inspection: false,
    presence: null,
    once: null,
    onlyUses: [],
    waitForOutcomeMs: null,
    signal: own.signal,
  });
}

// A closed fence refuses through the returned promise, so a feature's write or read rejects as an
// async port does.
function holdFenced<T>(fence: WorkerFence, work: () => Promise<T>): Promise<T> {
  if (fence.isClosed()) {
    return Promise.reject(new Error(FENCE_CLOSED));
  }

  return fence.hold(work);
}
