import { nameLog } from '@heynixie/logger';
import { systemActor } from '../../authoring/system-actor.ts';
import { cutSilentRequests } from '../../network/cut-silent-requests.ts';
import { openWorkNetwork } from '../../reach/open-work-network.ts';
import { buildFeatureReadTx } from '../../transactions/build-feature-read-tx.ts';
import { buildFeatureWriteTx } from '../../transactions/build-feature-write-tx.ts';
import type {
  ActionResult,
  AnyScope,
  Effect,
  Feature,
  Reach,
  Worker,
  WorkerActOptions,
  WorkerContext,
} from '../../types.ts';
import { buildPortScope } from '../bind-kits.ts';
import type { KitBindingDeps } from '../bind-kits.ts';
import { buildUnknownCauseIssue } from '../build-unknown-cause-issue.ts';
import type { OpenedKernel } from '../open-kernel.ts';
import { FENCE_CLOSED } from '../refuse-fenced.ts';
import type { WorkerFence, WorkerLoop } from '../start-worker-loops.ts';

// A silent service can't hold a round for longer.
const SILENT_AFTER_MS = 60_000;

interface FeatureLoopParts {
  readonly opened: OpenedKernel;
  readonly deps: KitBindingDeps;
  readonly fence: WorkerFence;

  // The subject types a cause may name.
  readonly causeTypes: ReadonlySet<string>;
}

// The loop of each worker, which gives each round its context: the owner's store, its operations and a
// network held to the places the round names.
export function buildFeatureLoops(
  feature: Pick<Feature, 'name' | 'workers'>,
  parts: FeatureLoopParts,
): WorkerLoop[] {
  return feature.workers.map((worker) => {
    const name: Effect = `${feature.name}.${worker.name}`;

    return {
      name,
      everyMs: worker.everyMs,
      ...(worker.backOffMs === undefined ? {} : { backOffMs: worker.backOffMs }),
      ...(worker.wakesOn === undefined ? {} : { wakesOn: worker.wakesOn }),
      ...(worker.batchesWakes === undefined ? {} : { batchesWakes: worker.batchesWakes }),
      work: async (atMs, signals) => {
        const signal = signals.signal;

        if (worker.runsWhileHeld !== true && parts.opened.context.allHeld.isHeld) {
          return { nextAtMs: null, isWaiting: true };
        }

        const reaches = await readReaches(feature.name, worker, parts);

        const opened = await openWorkNetwork(
          {
            ...parts.opened,
            write: (work) => holdFenced(parts.fence, () => parts.opened.context.write(work)),
          },
          { feature: feature.name, work: name, reaches, signal },
        );

        const context: WorkerContext<AnyScope> = {
          atMs,
          closing: signals.closing,
          signal,
          log: nameLog(parts.opened.context.writeLine, feature.name),
          act: (operation, input, options) =>
            runOwnAction(feature.name, parts, { operation, input, signal, options: options ?? {} }),
          network: cutSilentRequests(opened.network, parts.opened.context.clock, SILENT_AFTER_MS),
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
        };

        try {
          return await worker.work(context);
        } finally {
          opened.close();
        }
      },
    };
  });
}

// A round reads its places afresh. While a restored store waits for the user, no round goes outside,
// because what it would do may have been done since the copy.
function readReaches(
  feature: string,
  worker: Worker<AnyScope>,
  parts: FeatureLoopParts,
): Promise<readonly Reach[]> {
  const reaches = worker.reaches;

  if (reaches === undefined || parts.opened.context.restored.copyID !== null) {
    return Promise.resolve([]);
  }

  return holdFenced(parts.fence, () =>
    parts.opened.context.store.withReadTransaction(async (tx) => {
      const named = await reaches(buildFeatureReadTx(tx, buildPortScope(feature, parts.deps)));

      return named;
    }),
  );
}

// A closed fence refuses through the returned promise, so a feature's write or read rejects as an
// async port does.
function holdFenced<T>(fence: WorkerFence, work: () => Promise<T>): Promise<T> {
  if (fence.isClosed()) {
    return Promise.reject(new Error(FENCE_CLOSED));
  }

  return fence.hold(work);
}

interface OwnAction {
  readonly operation: string;
  readonly input: unknown;
  readonly signal: AbortSignal;
  readonly options: WorkerActOptions;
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

  const installed = parts.opened.context.operations.get(own.operation);

  if (installed?.feature !== feature) {
    return Promise.resolve({ kind: 'unreachable', operation: own.operation });
  }

  const cause = own.options.cause ?? [];
  const unknownCause = cause.find((subject) => !parts.causeTypes.has(subject.type));

  if (unknownCause !== undefined) {
    return Promise.reject(new Error(buildUnknownCauseIssue(unknownCause.type)));
  }

  const once = own.options.once;

  return parts.opened.actions.act({
    actor: systemActor(feature),
    cause,
    onlyUses: [],
    run: null,
    operation: own.operation,
    input: own.input,
    inspection: false,
    presence: null,

    // The log keeps no page of a live view, so a repeat of one runs again.
    once: once === undefined || !installed.storesResult ? null : `system/${feature}/${once}`,
    waitForOutcomeMs: null,
    signal: own.signal,
  });
}
