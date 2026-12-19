import type { ThreadFiles } from '@heynixie/files';
import type { Listing, Service, ShortIDs, WiredRead, WiredReadPort } from '@heynixie/kernel';
import type { Message } from '@heynixie/threads';
import type {
  ContextSource,
  Harness,
  SendOut,
  ThreadMessage,
  ToolHolder,
  ToolSurfaceFor,
} from '../../types.ts';
import { buildLoopFeature } from '../build-loop-feature.ts';
import { DEFAULT_LOOP_SETTINGS } from '../constants.ts';
import type { CopyLimits } from '../copies/types.ts';
import { readTranscript } from '../operations/read-transcript.ts';
import { writeFreshStart } from '../state/write-fresh-start.ts';
import { runThreadWork } from '../turn/run-thread-work.ts';
import type { ThreadRoundEnd } from '../turn/run-thread-work.ts';
import type { LoopRuntime } from '../turn/types.ts';
import { writeInterrupt } from '../turn/write-interrupt.ts';
import type {
  LoopModel,
  LoopOperations,
  TranscriptEntry,
  TranscriptInput,
  WriteUpdate,
} from '../types.ts';
import { attachKey, isAttachable } from './attach-key.ts';
import type { AgentPorts, Attachable } from './attach-key.ts';
import { buildStepThread } from './build-step-thread.ts';
import { AGENT_SERVICE } from './constants.ts';
import { holdTools } from './hold-tools.ts';

// The thread that reads a message.
export interface MessageReader {
  readonly threadID: string;

  // The operation behind a late result, whether or not this thread may run it. null once no
  // installed feature has it.
  readonly findOperation: (operation: string) => Listing | null;
}

// What the model reads and does through, such as the regular tools. It words what only a surface
// can: IDs and times as a model reads them, outside text fenced, and an action's late result.
export interface AgentSurface {
  readonly tools: ToolSurfaceFor<ToolHolder>;

  // A message with nothing left to read has null text.
  readonly wordMessage: (message: Message, reader: MessageReader) => Promise<ThreadMessage>;
}

// What one request goes out on.
export interface ChosenModel<Profile> {
  readonly profile: Profile;
  readonly contextWindow: number;

  // The most pictures one request carries, and the most bytes of them in base64. Left out, v1's limit.
  readonly images?: LoopModel['images'];

  // Sends with the profile's credential on the request.
  readonly send: SendOut;

  // Asked in the transaction that records a request's start. false sends nothing yet, so no request
  // goes to a model that was replaced since.
  readonly isCurrent?: LoopModel['isCurrent'];
}

export interface AgentOptions<Profile> {
  readonly harness: Harness<Profile>;

  // Finds the model that one of the feature's threads runs on now. null leaves the turn waiting, such as
  // until the user sets one up.
  readonly readModel: WiredReadPort<
    [feature: string, threadID: string],
    ChosenModel<Profile> | null
  >;
  readonly surface: (shortIDs: ShortIDs) => AgentSurface;

  // What gives one of the feature's threads words for the start of a turn, such as the memories that match
  // what was asked.
  readonly context: WiredReadPort<[feature: string, threadID: string], readonly ContextSource[]>;

  // The operations a context source may run. None when left out.
  readonly contextOperations?: readonly string[];

  // How long the host keeps what an action returned, as its own plan says. Left out, for good.
  readonly resultsKeptMs?: number;

  // What a thread may open: files().ofThread. Left out, the model sees no file and no picture.
  readonly files?: ThreadFiles;
  readonly zone: string;
  readonly ownerName: string;
  readonly onUpdate?: WriteUpdate;

  // Keeps a copy of each model request as it leaves, this long. Left out, nixie keeps none.
  readonly copies?: CopyLimits;
}

type AgentOwner = ReturnType<typeof buildLoopFeature>['feature'];

export interface AgentService extends Service<typeof AGENT_SERVICE, AgentOwner> {
  readonly owner: AgentOwner;

  // What agent.transcript reads, for a feature that keeps a part of one, such as a moment.
  readonly readTranscript: WiredReadPort<[input: TranscriptInput], readonly TranscriptEntry[]>;
}

export type AgentOperations = LoopOperations;

// The agent: the model loop as a service. It runs no worker of its own. A feature's runner, which the
// threads service steps, calls it for each step.
export function agent<Profile>(options: AgentOptions<Profile>): AgentService {
  const active = new Map<string, AbortController>();

  const held: { uses: readonly Attachable[typeof attachKey][] } = { uses: [] };

  const loop = buildLoopFeature(
    active,
    () => [],
    options.copies ?? null,
    (wired, threadID) => held.uses[0]?.interrupt(wired, threadID) ?? Promise.resolve(),
  );

  return {
    key: AGENT_SERVICE,
    owner: loop.feature,
    readTranscript: (wired, input) => loop.readPort(wired, (tx) => readTranscript(tx, input)),
    access: 'handlers',
    start: (uses, context) => {
      const attached = uses.flatMap((installed) => {
        const use: object = installed.use;

        return isAttachable(use) ? [use[attachKey]] : [];
      });

      const surface = options.surface(context.shortIDs);

      held.uses = attached;

      const runtime: Omit<LoopRuntime, 'modelFor' | 'tools' | 'context' | 'contextActFor'> = {
        system: '',
        onUpdate: options.onUpdate ?? (() => {}),
        settings: DEFAULT_LOOP_SETTINGS,
        zone: options.zone,
        ownerName: options.ownerName,
        active,
        ...(loop.copies === undefined ? {} : { copies: loop.copies }),
        ...(options.files === undefined ? {} : { files: options.files }),
        ...(options.resultsKeptMs === undefined ? {} : { resultsKeptMs: options.resultsKeptMs }),
      };

      const read = <T>(work: (wired: WiredRead) => Promise<T>) =>
        context.read((tx) => work(tx.wired));

      const ports: AgentPorts = {
        eraseTranscript: loop.runtime.eraseTranscript,
        startFresh: (wired, threadID) => loop.runPort(wired, (tx) => writeFreshStart(tx, threadID)),
        runTurns: async (step, runs) => {
          const system = await read((wired) =>
            runs.options.system(runs.binding.enterRead(wired), step.thread.id),
          );

          const sources = await read((wired) =>
            options.context(wired, runs.binding.feature, step.thread.id),
          );

          const actorID = step.capability.actor.id;

          // Made from the cause a step acts under, so a stop of the run stops it too.
          const contextCapability = context.capability(
            actorID,
            options.contextOperations ?? [],
            step.capability.cause,
          );

          const reader: MessageReader = {
            threadID: step.thread.id,
            findOperation: context.findOperation,
          };

          const runWork = () =>
            runThreadWork(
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
                context: sources,
                tools: surface.tools,
                toolsFor: (useKey) => surface.tools(holdTools(step, useKey)),
                contextActFor: () => (operation, input) =>
                  contextCapability.actUnchecked(operation, input),
                modelFor: async () => {
                  const chosen = await read((wired) =>
                    options.readModel(wired, runs.binding.feature, step.thread.id),
                  );

                  return chosen === null ? null : toLoopModel(options.harness, chosen);
                },
              },
              buildStepThread(step, runs.options, {
                system,
                wordMessage: (message) => surface.wordMessage(message, reader),
              }),
            );

          const ended = await runUntilHeard(step.interrupted, runWork, () =>
            step.commit((tx) =>
              loop.runPort(tx.wired, (ltx) => writeInterrupt(ltx, active, step.thread.id)),
            ),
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

function toLoopModel<Profile>(harness: Harness<Profile>, chosen: ChosenModel<Profile>): LoopModel {
  return {
    provider: harness(chosen.profile, chosen.send),
    contextWindow: chosen.contextWindow,
    ...(chosen.images === undefined ? {} : { images: chosen.images }),
    ...(chosen.isCurrent === undefined ? {} : { isCurrent: chosen.isCurrent }),
    copying: (onBody) =>
      harness(chosen.profile, async (url, init) => {
        const body = await readBody(init);

        await onBody(body);

        return chosen.send(url, init);
      }),
  };
}

async function readBody(init: RequestInit): Promise<Uint8Array> {
  const bytes = await new Response(init.body ?? null).arrayBuffer();

  return new Uint8Array(bytes);
}

// Runs the work, and records an interrupt as soon as the step hears it. Work that ended before the
// record was kept runs once more, so the turn ends now and not at its next try.
async function runUntilHeard(
  interrupted: AbortSignal,
  runWork: () => Promise<ThreadRoundEnd>,
  writeHeard: () => Promise<boolean>,
): Promise<ThreadRoundEnd> {
  if (interrupted.aborted) {
    await writeHeard();

    return runWork();
  }

  const heard: { writing: Promise<PromiseSettledResult<boolean>[]> } = {
    writing: Promise.resolve([]),
  };

  const hear = () => {
    // It fails only once the run is over, which the work finds for itself.
    heard.writing = Promise.allSettled([writeHeard()]);
  };

  interrupted.addEventListener('abort', hear, { once: true });

  try {
    const ended = await runWork();
    const [written] = await heard.writing;

    return written?.status === 'fulfilled' && written.value ? await runWork() : ended;
  } finally {
    interrupted.removeEventListener('abort', hear);
  }
}
