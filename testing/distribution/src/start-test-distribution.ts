import { onTestFinished } from 'bun:test';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import { createOutsideStorage } from '@heynixie/files/test-utils';
import type {
  Actor,
  Feature,
  OperationsOf,
  PassNetwork,
  Policy,
  Service,
  UntypedCapability,
} from '@heynixie/kernel';
import { createTestPassNetwork, startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import type { QuestionID, ResultOf, TestHost } from '@heynixie/kernel/test-utils';
import { createFakeProxies, createFakeRuntime } from '@heynixie/sandboxes/test-utils';
import { withSecrets } from '@heynixie/secrets';
import invariant from 'tiny-invariant';
import { buildTalkFeature } from './build-talk-feature.ts';
import { buildTestServices } from './build-test-services.ts';
import { createTestModel } from './create-test-model.ts';
import type { BuildFeatures, Caller, TestDistribution, TestDistributionOptions } from './types.ts';

const THREAD_ID = 'talk';
const OWNER: Actor = { id: 'owner', label: 'Owner' };
const ASSISTANT: Actor = { id: 'assistant', label: 'the assistant' };

// Use it for what a feature does; for the kernel or one core service use startTestHost, and for the standard distribution's wiring startTestNixie.
// It starts the features that build returns beside every core service, with workers running on a
// manual clock.
export async function startTestDistribution<const Features extends readonly Feature[]>(
  build: BuildFeatures<Features>,
  options: TestDistributionOptions = {},
): Promise<TestDistribution<Features>> {
  const outside = {
    model: createTestModel(),
    storage: createOutsideStorage().storage,
    runtime: createFakeRuntime().runtime,
    guestProxies: createFakeProxies().guestProxies,
  };

  // The search of every host, because a crashed host never closes its own.
  const searches: { readonly close: () => Promise<void> }[] = [];

  const createParts = () => {
    const talk = buildTalkFeature();
    const operations: string[] = [];

    const services = buildTestServices(outside, {
      threadID: THREAD_ID,
      owner: OWNER,
      assistant: ASSISTANT,
      zone: options.zone ?? 'UTC',
      listOperations: () => operations,
    });

    const built = build({
      threadID: THREAD_ID,
      readZone: services.readZone,
      owner: OWNER,
      assistant: ASSISTANT,
      threads: services.threads,
      devices: services.devices,
      files: services.files,
      secrets: services.secrets,
      agent: services.agent,
    });

    searches.push(services.search);
    operations.push(...built.features.flatMap((feature) => Object.keys(feature.operations)));

    return { talk, services, operations, features: [...built.features, talk.feature] };
  };

  const held = new Set<string>();

  const policy: Policy = (_wired, input) =>
    Promise.resolve({
      kind: held.has(input.operation) ? 'ask' : 'allow',
      reason: { text: 'the test policy', credits: [] },
    });

  // The host keeps these across a restart, so each reaches the services of the host that runs now.
  const current = { parts: createParts() };
  const transport = options.network ?? createTestPassNetwork().network;

  const network: PassNetwork = withSecrets(
    {
      fetch: (...args) => transport.fetch(...args),
      connect: (...args) => transport.connect(...args),
      localOrigins: new Set(),
    },
    {
      fetch: (...args) => current.parts.services.secrets.unsealing.fetch(...args),
      connect: (...args) => current.parts.services.secrets.unsealing.connect(...args),
    },
  );

  const closeSearches = makeCloseSearches(searches);

  // A refused start has opened the search indexes, and no cleanup is registered for them yet.
  const startFirstHost = async () => {
    try {
      return await startTestHost<readonly Feature[], readonly Service[]>({
        features: current.parts.features,
        services: current.parts.services.all,
        actors: [OWNER, ASSISTANT],
        policy,
        workers: 'running',
        ...(options.log === undefined ? {} : { log: options.log }),
        startMs: toMs(options.startsAt ?? 0),
        network,
        outbox: (wired, notice) => current.parts.services.threads.outbox(wired, notice),
        scrubText: (text) => current.parts.services.secrets.scrubText(text),
        scrubPayload: (event) => current.parts.services.secrets.scrubPayload(event),
        readFileFacts: (wired, file) => current.parts.services.files.readFileFacts(wired, file),
      });
    } catch (error) {
      await closeSearches();

      throw error;
    }
  };

  const running = { host: await startFirstHost() };

  // Registered after the host, so the host has stopped when these run.
  onTestFinished(closeSearches);
  onTestFinished(outside.model.checkReplies);

  const settle = async (): Promise<void> => {
    await waitForQuiet();

    outside.model.checkReplies();
  };

  await running.host.write(current.parts.talk.feature, (tx) =>
    current.parts.talk.work.open(tx.wired, { id: THREAD_ID, cause: [] }),
  );

  await settle();

  // The host, typed by the operations of the features that build returns.
  const readHost = () => typeHost<Features>(running.host);

  const toCaller = (
    open: () => ReturnType<TestHost<OperationsOf<Features>>['capability']>,
  ): Caller<Features> => {
    const caller = () => typeCaller<Features>(open());

    return {
      act: async (operation, input) => {
        const result = await caller().actByName(operation, input);

        await settle();

        invariant(result.kind === 'done', () => `${operation} ended ${JSON.stringify(result)}`);

        return result.value;
      },
      attempt: async (operation, input) => {
        const result = await caller().actByName(operation, input);

        await settle();

        return result;
      },
    };
  };

  const owner = () => readHost().capability();

  // Every operation of the features, and none of the kernel's own, so a card waits for the user.
  const assistant = () => {
    const kernel = readHost();

    const reach = kernel
      .capability()
      .reach.filter((operation) => current.parts.operations.includes(operation));

    return kernel.host.capability(ASSISTANT, reach);
  };

  // The kernel's own operations, as the user calls them.
  const you = () => typeHost<[]>(running.host).capability();

  // What answering each card needs, which the card itself leaves out.
  const asked = new WeakMap<object, { questionID: QuestionID; version: string | null }>();

  return {
    owner: toCaller(owner),
    assistant: toCaller(assistant),
    model: {
      reply: async (...replies: readonly ScriptedReply[]) => {
        outside.model.queueReplies(replies);

        await running.host.write(current.parts.talk.feature, current.parts.talk.writeModelChosen);

        await settle();
      },
    },
    advanceTo: async (at) => {
      running.host.clock.advance(toMs(at) - running.host.clock.now());

      await settle();
    },
    hold: (operation) => {
      held.add(operation);
    },
    release: (operation) => {
      held.delete(operation);
    },
    readOpenCards: async () => {
      const questions = await you().act('kernel.questions', { state: 'open' });

      invariant(questions.kind === 'done', 'the questions read');

      return questions.value.map((question) => {
        const drawn = question.description.kind === 'drawn' ? question.description : null;

        const card = {
          operation: question.operation,
          expiresAtMs: question.expiry?.atMs ?? null,
          description: drawn?.value ?? null,
        };

        asked.set(card, { questionID: question.id, version: drawn?.version ?? null });

        return card;
      });
    },
    answerCard: async (card, answer) => {
      const question = asked.get(card);

      invariant(question !== undefined, 'answer a card that readOpenCards returned');

      const result = await you().act('kernel.answer', {
        ...answer,
        questionID: question.questionID,
        seenDescriptionVersion: question.version,
      });

      await settle();

      invariant(result.kind === 'done', () => `the answer ended ${JSON.stringify(result)}`);

      return result.value;
    },
    readMessages: () =>
      running.host.host.readPorts((wired) =>
        current.parts.services.threads.readRecord(wired, THREAD_ID, {
          limit: Number.MAX_SAFE_INTEGER,
        }),
      ),
    restart: async () => {
      const next = createParts();

      // The old host's work in flight calls the old services until that host has stopped.
      running.host = await running.host.restart(next.features, next.services.all, () => {
        current.parts = next;
      });

      await settle();
    },

    // Builds and crashes before any await, so a feature may call it inside a write.
    crash: () => {
      current.parts = createParts();

      const starting = running.host.crash(current.parts.features, current.parts.services.all);

      return (async () => {
        running.host = await starting;

        await settle();
      })();
    },
    get kernel() {
      return readHost();
    },
  };
}

// Bun 1.5 keeps each onTestFinished callback, and all it can reach, until the process ends. So the
// cleanup empties the list, and is made out here, where it can reach nothing else of its test.
function makeCloseSearches(
  searches: { readonly close: () => Promise<void> }[],
): () => Promise<void> {
  return async () => {
    for (const search of searches.splice(0)) {
      await search.close();
    }
  };
}

function toMs(at: number | string): number {
  return typeof at === 'number' ? at : Date.parse(at);
}

// A test host of any features.
type AnyHost = TestHost<OperationsOf<readonly Feature[], readonly Service[]>>;

// The same host, typed by the operations of the features that a caller reads it by.
function typeHost<Features extends readonly Feature[]>(
  host: AnyHost,
): TestHost<OperationsOf<Features>>;

function typeHost(host: AnyHost): AnyHost {
  return host;
}

// A capability whose calls by name are typed by the operation that each names.
interface TypedCapability<Features extends readonly Feature[]> {
  readonly actByName: <Name extends keyof OperationsOf<Features> & string>(
    operation: Name,
    input: unknown,
  ) => Promise<ResultOf<OperationsOf<Features>[Name]>>;
}

function typeCaller<Features extends readonly Feature[]>(
  capability: UntypedCapability,
): TypedCapability<Features>;

function typeCaller(capability: UntypedCapability): UntypedCapability {
  return capability;
}
