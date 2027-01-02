import { isDeepStrictEqual } from 'node:util';
import { nameLog } from '@heynixie/logger';
import { match } from 'ts-pattern';
import { systemActor } from '../../authoring/system-actor.ts';
import { cutSilentRequests } from '../../network/cut-silent-requests.ts';
import { openWorkNetwork } from '../../reach/open-work-network.ts';
import { RuledOutError } from '../../reach/ruled-out-error.ts';
import { buildFeatureReadTx } from '../../transactions/build-feature-read-tx.ts';
import { buildFeatureWriteTx } from '../../transactions/build-feature-write-tx.ts';
import type {
  ActionResult,
  AnyScope,
  Effect,
  Feature,
  FeatureNetwork,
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

        if (parts.opened.context.allHeld.isHeld && !canRunHeld(worker, parts)) {
          return { nextAtMs: null, isWaiting: true };
        }

        const reaches = await readReaches(feature.name, worker, parts);

        using networks = new DisposableStack();

        const open = async (places: readonly Reach[], workerScope?: Reach['scope']) => {
          const opened = await openWorkNetwork(
            {
              ...parts.opened,
              workerScope,
              write: (work) => holdFenced(parts.fence, () => parts.opened.context.write(work)),
            },
            { feature: feature.name, work: name, reaches: places, signal },
          );

          networks.defer(opened.close);

          return cutSilentRequests(opened.network, parts.opened.context.clock, SILENT_AFTER_MS);
        };

        const network = await open(reaches.filter((reach) => reach.scope === undefined));

        const scoped: { reach: Reach; network: FeatureNetwork }[] = [];

        for (const reach of reaches) {
          if (reach.scope !== undefined) {
            scoped.push({ reach, network: await open([reach], reach.scope) });
          }
        }

        parts.opened.context.refusedPlaces.finishOpening({ feature: feature.name, work: name });

        const context: WorkerContext<AnyScope> = {
          atMs,
          closing: signals.closing,
          signal,
          log: nameLog(parts.opened.context.writeLine, feature.name),
          act: (operation, input, options) =>
            runOwnAction(feature.name, parts, { operation, input, signal, options: options ?? {} }),
          network,
          networkFor: (reach) =>
            scoped.find((item) => isDeepStrictEqual(item.reach, reach))?.network ?? null,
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
          const ended = await worker.work(context);

          // Health shows a place that the rules kept the round from, and that is no failure.
          return ended?.failures === undefined
            ? ended
            : {
                ...ended,
                failures: ended.failures.filter((failure) => !(failure instanceof RuledOutError)),
              };
        } catch (error) {
          // Health shows the place that the rules kept the round from, and the worker did not fail.
          if (error instanceof RuledOutError) {
            return { nextAtMs: null };
          }

          throw error;
        }
      },
    };
  });
}

// A restored store lets no round reach anything, so a worker that needs its network waits there.
function canRunHeld(worker: Worker<AnyScope>, parts: FeatureLoopParts): boolean {
  return match(worker.runsWhileHeld)
    .with(true, () => true)
    .with('only-a-pause', () => parts.opened.context.restored.copyID === null)
    .with(undefined, () => false)
    .exhaustive();
}

function readReaches(
  feature: string,
  worker: Worker<AnyScope>,
  parts: FeatureLoopParts,
): Promise<readonly Reach[]> {
  const reaches = worker.reaches;

  if (reaches === undefined) {
    return Promise.resolve([]);
  }

  return holdFenced(parts.fence, () =>
    parts.opened.context.store.withReadTransaction(async (tx) => {
      const scope = buildPortScope(feature, parts.deps);

      const named = await reaches(buildFeatureReadTx(tx, scope));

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

    // The feature's own operations are all that a worker may ask for.
    reach: listOwnOperations(feature, parts),
    run: null,
    operation: own.operation,
    input: own.input,
    inspection: false,
    presence: null,

    // The log keeps no page of a live view, so a repeat of one runs again.
    once: once === undefined || !installed.storesResult ? null : buildOnceKey(feature, parts, once),
    waitForOutcomeMs: null,
    signal: own.signal,
    onStarted: null,
  });
}

function listOwnOperations(feature: string, parts: FeatureLoopParts): readonly string[] {
  return parts.opened.context.operations
    .values()
    .filter((entry) => entry.feature === feature)
    .map((entry) => entry.name);
}

// The store keeps the key in the clear, and a worker may build one from an address or a letter's ID.
function buildOnceKey(feature: string, parts: FeatureLoopParts, once: string): string {
  const bytes = new TextEncoder().encode(JSON.stringify([feature, once]));

  return `system/${feature}/${parts.opened.context.fingerprint('kernel.once', bytes).toHex()}`;
}
