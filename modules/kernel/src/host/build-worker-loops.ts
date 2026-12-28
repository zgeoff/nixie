import { runApart } from '../act/run-apart.ts';
import { HELD_ANSWERS_PROJECTION } from '../holds/held-answers-projection.ts';
import { HOLDS_PROJECTION } from '../holds/holds-projection.ts';
import type { KernelContext } from '../kernel-parts.ts';
import { NOTICES_PROJECTION } from '../notices/notices-projection.ts';
import { QUESTIONS_PROJECTION } from '../questions/questions-projection.ts';
import type { Feature, HostPlan } from '../types.ts';
import type { KitBindingDeps } from './bind-kits.ts';
import { collectCauseTypes } from './collect-cause-types.ts';
import { KERNEL_DUE_LOOP } from './constants.ts';
import type { NamedService } from './create-host.ts';
import type { OpenedKernel } from './open-kernel.ts';
import { refuseFenced } from './refuse-fenced.ts';
import { buildResultExpiryLoop } from './result-expiry/build-result-expiry-loop.ts';
import type { WorkerFence, WorkerLoop } from './start-worker-loops.ts';
import { buildFeatureLoops } from './workers/build-feature-loops.ts';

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
  const causeTypes = collectCauseTypes(plan.features);
  const parts = { opened, deps, fence, causeTypes };

  return [
    buildDueLoop(opened, fence),
    ...(opened.context.resultsKeptMs === null
      ? []
      : [buildResultExpiryLoop(opened.context, fence, opened.context.resultsKeptMs)]),
    ...plan.features.flatMap((feature) => buildFeatureLoops(feature, parts)),
    ...(options.services ?? []).flatMap((service) =>
      buildFeatureLoops({ name: service.name, workers: service.running.workers ?? [] }, parts),
    ),
  ];
}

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
