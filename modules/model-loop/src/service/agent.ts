import type { ContextSource, ThreadMessage, ToolHolder, ToolSurfaceFor } from '@heynixie/agent';
import type { Service, WiredRead } from '@heynixie/kernel';
import type { Message } from '@heynixie/threads';
import { buildLoopFeature } from '../build-loop-feature.ts';
import { DEFAULT_LOOP_SETTINGS } from '../constants.ts';
import { runThreadWork } from '../turn/run-thread-work.ts';
import type { LoopRuntime } from '../turn/types.ts';
import type { LoopModel, LoopOperations, WriteUpdate } from '../types.ts';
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

export interface AgentOptions {
  // Finds the model that the feature's threads run on now. null leaves the turn waiting, such as until the user sets one up.
  readonly models: (feature: string) => Promise<LoopModel | null>;
  readonly surface: AgentSurface;

  // Words for the start of a turn, such as the memories that match what was asked.
  readonly context: readonly ContextSource[];
  readonly timeZone: string;
  readonly ownerName: string;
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

      const runtime: Omit<LoopRuntime, 'modelFor' | 'tools'> = {
        system: '',
        context: options.context,
        onUpdate: options.onUpdate ?? (() => {}),
        settings: DEFAULT_LOOP_SETTINGS,
        timeZone: options.timeZone,
        ownerName: options.ownerName,
        active,
      };

      const read = <T>(work: (wired: WiredRead) => Promise<T>) =>
        context.read((tx) => work(tx.wired));

      const ports: AgentPorts = {
        eraseTranscript: loop.runtime.eraseTranscript,
        runTurns: async (step, runs) => {
          const system = await read((wired) =>
            runs.options.system(runs.binding.enterRead(wired), step.thread.id),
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
              modelFor: () => options.models(runs.binding.feature),
            },
            buildStepThread(step, runs.options, {
              system,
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
