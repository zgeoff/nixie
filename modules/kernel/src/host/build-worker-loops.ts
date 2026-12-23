import { nameLog } from '@heynixie/logger';
import { runApart } from '../act/run-apart.ts';
import { systemActor } from '../authoring/system-actor.ts';
import { HELD_ANSWERS_PROJECTION } from '../holds/held-answers-projection.ts';
import { HOLDS_PROJECTION } from '../holds/holds-projection.ts';
import type { KernelContext } from '../kernel-parts.ts';
import { NOTICES_PROJECTION } from '../notices/notices-projection.ts';
import { QUESTIONS_PROJECTION } from '../questions/questions-projection.ts';
import { buildFeatureReadTx } from '../transactions/build-feature-read-tx.ts';
import { buildFeatureWriteTx } from '../transactions/build-feature-write-tx.ts';
import type { ActionResult, Feature, HostPlan } from '../types.ts';
import { buildPortScope } from './bind-kits.ts';
import type { KitBindingDeps } from './bind-kits.ts';
import type { NamedService } from './create-host.ts';
import type { OpenedKernel } from './open-kernel.ts';
import { FENCE_CLOSED, refuseFenced } from './refuse-fenced.ts';
import { buildResultExpiryLoop } from './result-expiry/build-result-expiry-loop.ts';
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

// The kernel's own loops, named kernel.due and, when results expire, kernel.result-expiry, then each
// feature worker as <feature>.<worker>, then each worker a service started, as its owner.
export function buildWorkerLoops(
  plan: HostPlan<readonly Feature[]>,
  opened: OpenedKernel,
  deps: KitBindingDeps,
  options: LoopOptions = {},
): WorkerLoop[] {
  const fence = options.fence ?? OPEN_FENCE;

  return [
    buildDueLoop(opened, fence),
    ...(opened.context.resultsKeptMs === null
      ? []
      : [buildResultExpiryLoop(opened.context, fence, opened.context.resultsKeptMs)]),
    ...plan.features.flatMap((feature) => buildFeatureLoops(feature, { opened, deps, fence })),
    ...(options.services ?? []).flatMap((service) =>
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

// What the loop reads: the questions and their expiry, the notices, the holds and the held answers.
const KERNEL_DUE_KINDS = [
  ...new Set([
    ...QUESTIONS_PROJECTION.kinds,
    ...NOTICES_PROJECTION.kinds,
    ...HOLDS_PROJECTION.kinds,
    ...HELD_ANSWERS_PROJECTION.kinds,
  ]),
];

// Expires due questions, gives the held answers again and delivers due notices, each whether or not
// another failed, then returns when the next question or notice falls due.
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
    wakesOn: { kinds: KERNEL_DUE_KINDS },
    work: async (atMs, signals) => {
      const areas = opened.parts();
      const next: { atMs: number | null } = { atMs: null };

      const works = [
        () => areas.questions.expireDue(write, signals.closing),
        () => areas.questions.runHeld(write, signals.closing),
        async () => {
          next.atMs = await write(async (ktx) => {
            await areas.notices.deliverDue(ktx, atMs);

            const expiryAtMs = await areas.questions.readNextExpiryAtMs(ktx);
            const noticeAtMs = await areas.notices.readNextAttemptAtMs(ktx);

            return pickEarliestMs(expiryAtMs, noticeAtMs);
          });
        },
      ];

      await runApart(
        works.map((work) => () => {
          if (signals.closing.aborted) {
            return Promise.resolve();
          }

          refuseFenced(fence);

          return fence.hold(work);
        }),
      );

      return { nextAtMs: next.atMs };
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
  feature: Pick<Feature, 'name' | 'workers'>,
  parts: FeatureLoopParts,
): WorkerLoop[] {
  return feature.workers.map((worker) => {
    const name = `${feature.name}.${worker.name}`;

    return {
      name,
      everyMs: worker.everyMs,
      ...(worker.backOffMs === undefined ? {} : { backOffMs: worker.backOffMs }),
      ...(worker.wakesOn === undefined ? {} : { wakesOn: worker.wakesOn }),
      ...(worker.batchesWakes === undefined ? {} : { batchesWakes: worker.batchesWakes }),
      work: (atMs, signals) => {
        const signal = signals.signal;

        if (worker.runsWhileHeld !== true && parts.opened.context.allHeld.isHeld) {
          return Promise.resolve({ nextAtMs: null, isWaiting: true });
        }

        return worker.work({
          atMs,
          closing: signals.closing,
          signal,
          log: nameLog(parts.opened.context.writeLine, feature.name),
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
  if (parts.fence.isClosed()) {
    return Promise.reject(new Error(FENCE_CLOSED));
  }

  if (parts.opened.context.operations.get(own.operation)?.feature !== feature) {
    return Promise.resolve({ kind: 'unreachable', operation: own.operation });
  }

  return parts.opened.actions.act({
    actor: systemActor(feature),
    cause: [],
    onlyUses: [],
    run: null,
    operation: own.operation,
    input: own.input,
    inspection: false,
    presence: null,
    once: null,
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
