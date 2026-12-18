import { existsSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { toThreadRef } from '@heynixie/agent';
import type { ModelProvider } from '@heynixie/agent';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { defineFeature, done, startHostPlan } from '@heynixie/kernel';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { threads } from '@heynixie/threads';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { buildNixieHostPlan } from '../../start/build-nixie-host-plan.ts';
import { installNixieHost } from '../../start/install-nixie-host.ts';
import { makeCapabilityFor } from '../../start/make-capability-for.ts';
import { openNixieKeyRing } from '../../start/open-nixie-key-ring.ts';
import { pickNixieActors } from '../../start/pick-nixie-actors.ts';
import { systemIDs } from '../../start/system-ids.ts';

export interface CallHostPlan {
  readonly dataPath: string;

  // Where the probe tool asks; a service that never answers holds the tool use open.
  readonly serviceURL: string;
  readonly provider: ModelProvider;

  // The service's HTTP client; the process that starts the host passes its own fetch.
  readonly fetch: (url: URL, init: RequestInit) => Promise<Response>;
}

// What a test reads back of the conversation and the loop's record of the turn.
export interface CallState {
  readonly texts: readonly (string | null)[];
  readonly entries: readonly { readonly kind: string; readonly detail: unknown }[];
}

interface CallEntry {
  readonly kind: string;
  readonly detail: unknown;
  readonly text: string | null;
}

// What a test reads back of a task: its own transcript, the conversation's, and each task's state.
export interface TaskState {
  readonly task: readonly CallEntry[];
  readonly conversation: readonly CallEntry[];
  readonly tasks: readonly { readonly state: string; readonly report: string | null }[];
}

// The name the model calls the probe operation by.
export const PROBE_TOOL_NAME = 'probe_wait';

// One key for every process a test starts, so each opens the same log.
const ROOT_KEY = Uint8Array.from({ length: 32 }, (_, index) => index + 11);
const DEPS = { clock: systemClock, ids: systemIDs };

// The standard distribution's host plan, with one synthetic tool added to the assistant's reach
// that waits on a service, started on a SQLite file as the distribution starts it. A test kills the
// process while the tool waits, and starts it again on the same file.
export async function startCallHost(plan: CallHostPlan) {
  const config = {
    dataPath: plan.dataPath,
    rootKeyPath: join(dirname(plan.dataPath), 'root.key'),
    zone: 'UTC',
    ownerName: 'Robin',
  };

  if (!existsSync(plan.dataPath)) {
    writeFileSync(config.rootKeyPath, ROOT_KEY);

    const installed = await installNixieHost(config, { ...DEPS, onCommitHookError: logError });

    invariant(installed.kind === 'installed', `install refused: ${JSON.stringify(installed)}`);
  }

  const key = openNixieKeyRing(config.rootKeyPath);

  invariant(key.kind === 'opened', `the root key did not open: ${JSON.stringify(key)}`);

  const opened = await openSqliteStore(plan.dataPath, { onCommitHookError: logError });

  invariant(opened.kind === 'opened', `the store did not open: ${opened.kind}`);

  const nixie = buildNixieHostPlan(opened.store, key.keyRing, config, {
    ...DEPS,
    model: {
      bootstrap: {
        profile: {
          api: 'anthropic-messages',
          model: 'orchard-large',
          baseURL: 'https://models.orchard.test/v1',
          credential: { kind: 'api_key' },
          effort: 'medium',
          cacheLifetime: 'short',
        },
        contextWindow: 200_000,
      },
      makeProvider: () => plan.provider,
    },
  });

  const running = nixie.built.assistant.threading;

  invariant(running !== null, 'the distribution runs its threads on the service');

  // The distribution's own threads, whose conversation may also call the probe.
  const threading = threads({
    get actorID() {
      return nixie.built.assistant.readActorIDs().assistant;
    },
    get userID() {
      return nixie.built.assistant.readActorIDs().owner;
    },
    operationsFor: (kind) =>
      kind === 'conversation'
        ? [...running.operationsFor(kind), 'probe.wait']
        : running.operationsFor(kind),
    exchange: { limit: 20, tells: CONVERSATION_THREAD_ID },
  });

  const started = await startHostPlan(
    {
      ...nixie.plan,
      services: (nixie.plan.services ?? []).map((service) =>
        service.key === threading.key ? threading : service,
      ),
      outbox: { get: () => threading.outbox },
      features: [...nixie.plan.features, buildProbeFeature(plan)],
      bind: (host) => {
        nixie.plan.bind(host);

        const actors = pickNixieActors(host.actors);

        const installed = new Set(
          nixie.plan.features.flatMap((feature) => Object.keys(feature.operations)),
        );

        nixie.built.assistant.bind({
          capability: host.capability(
            actors.assistant,
            [...nixie.built.assistant.reach, 'probe.wait'],
            {
              cause: [toThreadRef(CONVERSATION_THREAD_ID)],
            },
          ),
          shortIDs: host.shortIDs,
          runRead: host.readPorts,
          readMemoryContext: (input, cause) =>
            host
              .capability(actors.assistant, ['memory.context'], { cause })
              .act('memory.context', input),
          assistantActorID: actors.assistant.id,
          ownerActorID: actors.owner.id,
          capabilityFor: makeCapabilityFor(host, actors.assistant, installed),
        });
      },
    },
    { mode: 'start' },
  );

  invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);

  const owner = started.host.capability(pickNixieActors(started.host.actors).owner, [
    'conversation.post',
    'conversation.read',
    'agent.transcript',
    'tasks.start',
    'tasks.list',
  ]);

  const readEntries = async (threadID: string) => {
    const transcript = await owner.act('agent.transcript', { threadID });

    invariant(transcript.kind === 'done', `the transcript read ended ${transcript.kind}`);

    return transcript.value.map((entry) => ({
      kind: entry.kind,
      detail: entry.detail,
      text: entry.text,
    }));
  };

  return {
    host: started.host,

    stop: async () => {
      await started.host.stop();
    },
    post: (text: string) => owner.act('conversation.post', { text }),
    startTask: async (name: string, brief: string) => {
      const task = await owner.act('tasks.start', { name, brief });

      invariant(task.kind === 'done', `the task start ended ${task.kind}`);

      return task.value.taskID;
    },
    readTaskState: async (): Promise<TaskState> => {
      const first = await owner.act('tasks.list', { include: 'all' });

      invariant(first.kind === 'done', `the task list ended ${first.kind}`);

      const taskIDs = first.value.tasks.map((view) => view.taskID);

      invariant(taskIDs.length === 1, `the test reads one task, not ${taskIDs.length}`);

      // The task's transcript first, so a turn it shows as ended has its report in the others.
      const task = await readEntries(`tasks/${taskIDs.join('')}`);
      const conversation = await readEntries(CONVERSATION_THREAD_ID);
      const listed = await owner.act('tasks.list', { include: 'all' });

      invariant(listed.kind === 'done', `the task list ended ${listed.kind}`);

      return {
        task,
        conversation,
        tasks: listed.value.tasks.map((view) => ({ state: view.state, report: view.report })),
      };
    },
    readState: async (): Promise<CallState> => {
      // The transcript first, so a turn it shows as ended has its reply in the conversation read.
      const transcript = await owner.act('agent.transcript', { threadID: CONVERSATION_THREAD_ID });
      const read = await owner.act('conversation.read', {});

      invariant(read.kind === 'done', `the conversation read ended ${read.kind}`);
      invariant(transcript.kind === 'done', `the transcript read ended ${transcript.kind}`);

      return {
        texts: read.value.map((message) => (message.state === 'present' ? message.text : null)),
        entries: transcript.value.map((entry) => ({ kind: entry.kind, detail: entry.detail })),
      };
    },
  };
}

function logError(error: unknown): void {
  console.error(error);
}

function buildProbeFeature(plan: CallHostPlan) {
  const kit = defineFeature<object>()({ name: 'probe', subjects: {}, migrations: [] });

  const wait = kit.operation({
    description: 'Asks the test service about a word, and waits for its answer.',
    input: z.object({ word: z.string() }),
    output: z.object({ answer: z.string() }),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Ask about ${input.word}.`, fields: [] }),
    prepare: async (input, context) => {
      const response = await plan.fetch(new URL(`/words/${input.word}`, plan.serviceURL), {
        signal: context.signal,
      });

      return response.text();
    },
    apply: (_tx, _input, prepared) => Promise.resolve(done({ answer: prepared })),
  });

  return kit.feature({ operations: { 'probe.wait': wait } });
}
