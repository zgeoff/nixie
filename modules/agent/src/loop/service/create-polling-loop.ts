import type {
  FeatureKit,
  Service,
  ServiceContext,
  ShortIDs,
  WiredRead,
  Worker,
} from '@heynixie/kernel';
import { AGENT_SERVICE } from '../../constants.ts';
import type { AgentRuntime, ContextSource, ThreadPool, ToolSurfaceFor } from '../../types.ts';
import { buildLoopFeature } from '../build-loop-feature.ts';
import { DEFAULT_LOOP_SETTINGS } from '../constants.ts';
import { buildPollingWorkers } from '../model-loop.ts';
import type { FixedThread } from '../model-loop.ts';
import type { LoopRuntime } from '../turn/types.ts';
import type { LoopModel, LoopScope, ModelLoop, WriteUpdate } from '../types.ts';

export interface PollingLoopOptions {
  // The actor that every thread and every context source acts as.
  readonly actorID: string;

  // The model for a thread now, or null while its turn must wait.
  readonly readModel: (wired: WiredRead, threadID: string) => Promise<LoopModel | null>;

  // The context sources each turn reads, such as the skill catalog and memory.
  readonly readContext: () => readonly ContextSource[];

  // The operations a context source may run for a thread.
  readonly contextOperations: readonly string[];

  // The user's IANA zone, such as Australia/Sydney, in which each message's time reaches the model.
  readonly zone: string;

  // The name the user's messages show as their sender.
  readonly ownerName: string;
  readonly onUpdate?: WriteUpdate;
  readonly buildSurface: (shortIDs: ShortIDs) => ToolSurfaceFor;

  // The threads to poll. Called once as the service starts, so nothing in it may act yet: a fixed
  // thread is built on its first round, and a pool lists its own each round.
  readonly threads: (context: ServiceContext) => {
    readonly fixed: readonly FixedThread[];
    readonly pools: readonly ThreadPool[];
  };
}

export interface PollingLoop extends Service<typeof AGENT_SERVICE, ModelLoop['feature']> {
  readonly owner: ModelLoop['feature'];

  // What tasks and the distribution ask of the loop, each in the caller's transaction.
  readonly runtime: AgentRuntime;
}

// The loop that polls its threads, as a service: it owns the transcript and agent.thread, and its
// workers come from start, once the host can say what each thread may do.
export function createPollingLoop(options: PollingLoopOptions): PollingLoop {
  const active = new Map<string, AbortController>();

  const loop = buildLoopFeature(active, () => []);

  return {
    key: AGENT_SERVICE,
    owner: loop.feature,
    runtime: loop.runtime,
    start: (_uses, context) => {
      const threads = options.threads(context);

      const runtime: LoopRuntime = {
        modelFor: (thread) => context.read((tx) => options.readModel(tx.wired, thread.threadID)),
        tools: options.buildSurface(context.shortIDs),
        system: '',
        context: options.readContext(),
        readContextAct: (thread) => {
          const capability = context.capability(
            options.actorID,
            options.contextOperations,
            thread.capability.cause,
          );

          return (operation, input) => capability.actUnchecked(operation, input);
        },
        onUpdate: options.onUpdate ?? (() => {}),
        settings: DEFAULT_LOOP_SETTINGS,
        timeZone: options.zone,
        ownerName: options.ownerName,
        active,
      };

      const kit: Pick<FeatureKit<LoopScope>, 'worker'> = {
        worker: (worker: Worker<LoopScope>) => worker,
      };

      return { workers: buildPollingWorkers(kit, runtime, threads.fixed, threads.pools) };
    },
  };
}
