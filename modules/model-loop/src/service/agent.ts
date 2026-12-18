import type { ContextSource, ThreadMessage, ToolHolder, ToolSurfaceFor } from '@heynixie/agent';
import type { Service, WiredRead } from '@heynixie/kernel';
import type { Message } from '@heynixie/threads';
import { buildLoopFeature } from '../build-loop-feature.ts';
import { DEFAULT_LOOP_SETTINGS } from '../constants.ts';
import { runThreadWork } from '../turn/run-thread-work.ts';
import type { LoopRuntime } from '../turn/types.ts';
import type { LoopModel, LoopOperations, LoopSettings, WriteUpdate } from '../types.ts';
import { attachKey, isAttachable } from './attach-key.ts';
import type { AgentPorts } from './attach-key.ts';
import { buildStepThread } from './build-step-thread.ts';
import { AGENT_SERVICE } from './constants.ts';
import { holdTools } from './hold-tools.ts';

// What the model reads and does through, such as the regular tools. It words what only a surface
// can: IDs and times as a model reads them, outside text fenced, and an action's late result.
export interface AgentSurface {
  readonly tools: ToolSurfaceFor<ToolHolder>;

  // A message with nothing left to read has null text.
  readonly wordMessage: (message: Message, threadID: string) => Promise<ThreadMessage>;
}

export interface ModelAsked {
  readonly threadID: string;

  // The name the thread chose, or null for its own feature's default.
  readonly model: string | null;
  readonly feature: string;
}

export interface AgentOptions {
  // Finds the model now. null leaves the turn waiting, such as until the user sets one up.
  readonly models: (asked: ModelAsked) => Promise<LoopModel | null>;
  readonly surface: AgentSurface;

  // Context that no feature gives through contextSource yet.
  readonly context?: readonly ContextSource[];
  readonly timeZone: string;
  readonly ownerName: string;
  readonly settings?: Partial<LoopSettings>;
  readonly onUpdate?: WriteUpdate;
}

type AgentOwner = ReturnType<typeof buildLoopFeature>['feature'];

export interface AgentService extends Service<typeof AGENT_SERVICE, AgentOwner> {
  readonly owner: AgentOwner;
}

export type AgentOperations = LoopOperations;

// The agent: the model loop as a service. It runs no worker of its own. A feature's runner, which the
// threads service steps, calls it for each step.
export function agent(options: AgentOptions): AgentService {
  const active = new Map<string, AbortController>();

  const loop = buildLoopFeature(active, () => []);

  return {
    key: AGENT_SERVICE,
    owner: loop.feature,
    start: (uses, context) => {
      const attached = uses.flatMap((installed) => {
        const use: object = installed.use;

        return isAttachable(use) ? [use[attachKey]] : [];
      });

      const sources: readonly ContextSource[] = [
        ...(options.context ?? []),
        ...attached.flatMap((use) => (use.context === undefined ? [] : [use.context])),
      ];

      const gates = attached.flatMap((use) => (use.gate === undefined ? [] : [use.gate]));

      const runtime: Omit<LoopRuntime, 'modelFor' | 'tools'> = {
        system: '',
        context: sources,
        gates,
        onUpdate: options.onUpdate ?? (() => {}),
        settings: { ...DEFAULT_LOOP_SETTINGS, ...options.settings },
        timeZone: options.timeZone,
        ownerName: options.ownerName,
        active,
      };

      const read = <T>(work: (wired: WiredRead) => Promise<T>) =>
        context.read((tx) => work(tx.wired));

      const ports: AgentPorts = {
        read,
        eraseTranscript: loop.runtime.eraseTranscript,
        readIdleSinceMs: loop.runtime.readIdleSinceMs,
        runTurns: async (step, runs) => {
          const setUp = await read((wired) =>
            runs.hooks.setUp(runs.binding.enterRead(wired), step.thread.id),
          );

          const ended = await runThreadWork(
            {
              act: () => Promise.reject(new Error('a turn acts only through its thread')),
              read: (work) => context.read((tx) => loop.readPort(tx.wired, work)),
              write: (work) => step.commit((tx) => loop.runPort(tx.wired, work)),
              signal: step.stopped,
              get atMs() {
                return context.clock.now();
              },
            },
            {
              ...runtime,
              tools: options.surface.tools,
              toolsFor: (useKey) => options.surface.tools(holdTools(step, useKey)),
              modelFor: () =>
                options.models({
                  threadID: step.thread.id,
                  model: setUp.model ?? null,
                  feature: runs.binding.feature,
                }),
            },
            buildStepThread(step, runs.hooks, {
              setUp,
              wordMessage: options.surface.wordMessage,
            }),
          );

          return ended.nextAtMs === null ? undefined : { nextAtMs: ended.nextAtMs };
        },
      };

      const releases = attached.map((use) => use.attach(ports));

      return {
        stop: () => {
          for (const release of releases) {
            release();
          }

          return Promise.resolve([]);
        },
      };
    },
  };
}
