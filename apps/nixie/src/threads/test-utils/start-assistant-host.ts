import { agent } from '@heynixie/agent';
import type { ModelRequest, Outage } from '@heynixie/agent';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import { createConversation } from '@heynixie/conversation';
import { files } from '@heynixie/files';
import { createOutsideStorage, createShed, encodeTestPicture } from '@heynixie/files/test-utils';
import { defineFeature, field } from '@heynixie/kernel';
import type { Actor, Policy, ShortIDs, SubjectRef } from '@heynixie/kernel';
import { startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { search } from '@heynixie/search';
import { buildFakeEncoderSession, buildFakeKeywordIndex } from '@heynixie/search/test-utils';
import { threads } from '@heynixie/threads';
import { buildChores, buildYard } from '@heynixie/threads/test-utils';
import { createTime } from '@heynixie/time';
import { timers } from '@heynixie/timers';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { makeToolSurface } from '../../tools/make-tool-surface.ts';
import { makeMessageWording } from '../../tools/messages/make-message-wording.ts';
import { makeUserWording } from '../../tools/messages/make-user-wording.ts';
import type { ToolSurfaceOptions } from '../../tools/types.ts';

const USER: Actor = { id: 'user', label: 'User' };
const ASSISTANT: Actor = { id: 'assistant', label: 'Assistant' };
const ZONE = 'Europe/London';

// A Tuesday, when London's clocks read UTC.
const START_MS = Date.parse('2027-03-02T18:00:00Z');

export interface AssistantHostOptions {
  // The operations the user is asked about first.
  readonly asks?: readonly string[];
}

// What a start of nixie may change from the one before it.
interface Facts {
  readonly outage: Outage | null;
}

// The conversation on the real threads, agent, timers and files services, with the regular tools and a
// scripted model. The worker loops run on the manual clock.
export async function startAssistantHost(options: AssistantHostOptions = {}) {
  const scripted = buildScriptedProvider();
  const storage = createOutsideStorage().storage;
  const model = { contextWindow: 200_000 };
  let facts: Facts = { outage: null };

  const build = () => {
    const held: { shortIDs: ShortIDs | null; nowMs: () => number } = {
      shortIDs: null,
      nowMs: () => START_MS,
    };

    const filing = files.create({
      storage,
      userID: USER.id,
      threadType: 'threads.thread',
      uploads: [{ types: ['image/png'], maxBytes: 1024 * 1024, maxPerMessage: 2 }],
    });

    const buildSurface = (shortIDs: ShortIDs): ToolSurfaceOptions => ({
      gate: null,
      shortIDs,
      zone: () => ZONE,
      collectResultMarks: null,
      readFile: (threadID, fileID, wired) =>
        filing.readThreadFile.readInfo(threadID, fileID, wired),
    });

    const chat = createConversation({
      renderSystem: () => Promise.resolve('You help your human.'),
      ownerName: 'your human',
      readZone: () => Promise.resolve(ZONE),
      wordForUser: (wired, message) => {
        invariant(held.shortIDs !== null, 'nixie has not started');

        const word = makeUserWording({
          surface: buildSurface(held.shortIDs),
          ownerName: 'your human',
          nowMs: held.nowMs,
          threadID: 'conversation',
          findOperation: () => null,
        });

        return word(wired, message);
      },
      readDeviceName: (_wired, cause) =>
        Promise.resolve(cause.find((one) => one.type === 'devices.session')?.id ?? null),
    });

    const time = createTime({ readZone: () => Promise.resolve(ZONE) });
    const shed = createShed();
    const devices = buildDevices();
    const chores = buildChores({ workOn: () => 'over' });

    const yard = buildYard({
      dig: (bed) => Promise.resolve(`dug ${bed}`),
      fetch: (page) => Promise.resolve(`the page ${page}`),
      plant: () => {},
    });

    const service = threads.create({
      actorID: ASSISTANT.id,
      userID: USER.id,
      operationsFor: () => [
        'yard.plant',
        'shed.order',
        'shed.paint',
        'threads.read',
        'time.now',
        'conversation.quiet',
      ],
      isKindNamed: () => true,
      wakeLimit: { times: 20, tells: 'conversation' },
      isRecordSearchable: true,
      giveFiles: filing.giveMarked,
    });

    const running = agent.create({
      harness: () => scripted.provider,
      readModel: () =>
        Promise.resolve({
          profile: null,
          contextWindow: model.contextWindow,
          send: () => Promise.reject(new Error('the scripted model sends nothing')),
        }),
      buildSurface: (shortIDs) => {
        held.shortIDs = shortIDs;

        const surface = buildSurface(shortIDs);

        return {
          tools: makeToolSurface(surface),
          wordMessage: makeMessageWording({
            surface,
            ownerName: 'your human',
            nowMs: () => held.nowMs(),
          }),
        };
      },
      readContext: () => Promise.resolve([]),
      zone: ZONE,
      ownerName: 'your human',
      appVersion: '2.0.0',
      outage: facts.outage,
    });

    const searching = search.create({
      openKeywordIndex: buildFakeKeywordIndex,
      encoder: {
        id: 'fake',
        open: () => Promise.resolve(buildFakeEncoderSession({ meanings: {} })),
      },
      excludedWords: [],
      report: () => {},
    });

    return {
      held,
      chat,
      chores,
      devices,
      filing,
      outbox: service.outbox,
      features: [chat.feature, time, shed.feature, yard, devices.feature, chores.feature] as const,
      services: [
        filing,
        timers.create({ readZone: () => Promise.resolve(ZONE) }),
        searching,
        service,
        running,
      ] as const,
    };
  };

  const policy: Policy = (_wired, input) =>
    Promise.resolve({
      kind: options.asks?.includes(input.operation) === true ? 'ask' : 'allow',
      reason: { text: 'The rules say so.', credits: [] },
    });

  let parts = build();

  let testHost = await startTestHost({
    features: parts.features,
    services: parts.services,
    actors: [USER, ASSISTANT],
    startMs: START_MS,
    workers: 'running',
    policy,
    outbox: (wired, notice) => parts.outbox(wired, notice),
  });

  const clock = testHost.clock;

  parts.held.nowMs = () => clock.now();

  await testHost.host.writePorts((wired) => parts.chat.open(wired));

  const act = async (
    operation: string,
    input: unknown,
    cause: readonly SubjectRef[] = [],
  ): Promise<unknown> => {
    const result = await testHost.capability(undefined, { cause }).actByName(operation, input);

    invariant(result.kind === 'done', `${operation} ended ${JSON.stringify(result)}`);

    await waitForQuiet();

    return result.value;
  };

  return {
    startMs: START_MS,
    script: scripted.push,
    requests: scripted.requests,
    model,
    clock,
    act,
    settle: () => waitForQuiet(),

    // Moves the time on, and lets nixie finish what came due.
    pass: async (durationMs: number) => {
      clock.advance(durationMs);

      await waitForQuiet();
    },

    // Posts as the user, and returns the message's ID.
    post: async (input: object, cause: readonly SubjectRef[] = []) => {
      const posted = await act('conversation.post', input, cause);

      return z.object({ messageID: z.string() }).parse(posted).messageID;
    },
    read: (input: object = {}) => act('conversation.read', input),

    // Uploads a picture as the user, and returns its file ID.
    upload: async (name: string) => {
      const bytes = await encodeTestPicture({ width: 4, height: 3 }, 'png');
      const made = await act('files.upload', { name, mediaType: 'image/png', bytes: bytes.length });

      const fileID = z.object({ file: z.string() }).parse(made).file;

      await parts.filing.web.writeUpload(fileID, bytes);

      return fileID;
    },

    // Reminds the user in the conversation, as a feature of its own.
    remind: async (about: string, dueAtMs = clock.now()) => {
      await testHost.host.writePorts((wired) =>
        parts.devices.messages.deliver(wired, 'conversation', 'nudge', {
          key: about,
          value: { atMs: dueAtMs, about },
          copies: [],
          wake: true,
          dueAtMs,
        }),
      );

      await waitForQuiet();
    },

    // What each run of a chore heard, by run.
    readChores: () => testHost.read(parts.chores.feature, (tx) => parts.chores.readHeard(tx)),
    readShortID: (subject: SubjectRef) => testHost.host.shortIDs.readShortID(subject),

    // What the newest of the model's requests adds: its last message, as the model reads it.
    readLastInput: () => readLastInput(scripted.requests.at(-1)),

    // Answers the one open question as the user.
    answer: async (choice: 'approve' | 'decline') => {
      const open = await testHost.capability().act('kernel.questions', { state: 'open' });

      invariant(open.kind === 'done', 'the questions read was refused');

      const [question] = open.value;

      invariant(question?.description.kind === 'drawn', 'no question is open');

      await act('kernel.answer', {
        questionID: question.id,
        choice,
        seenDescriptionVersion: question.description.version,
      });
    },

    // Stops nixie, and starts it again once the time has passed.
    sleep: async (durationMs: number) => {
      const fromMs = clock.now();

      facts = { outage: { fromMs, toMs: fromMs + durationMs } };
      parts = build();
      parts.held.nowMs = () => clock.now();

      const restarting = testHost.restart(parts.features, parts.services);

      clock.advance(durationMs);

      testHost = await restarting;

      await waitForQuiet();
    },
  };
}

// Declares the session a user's action comes from, whose ID here is the device's name, and sends the
// conversation words of its own, as a reminder does.
function buildDevices() {
  const nudge = threads.messages.type({
    value: z.object({ atMs: field.time(), about: field.outsideText() }),
    pickShownAs: () => 'reminder',
    formatWords: (shown) => `It is ${String(shown.atMs)}. Remember: ${shown.about}`,
  });

  const kit = defineFeature<object>()({
    name: 'devices',
    subjects: { session: { shortIDPrefix: 'ses' } },
    migrations: [],
    uses: { messages: threads.messages.use({ nudge }) },
  });

  return { feature: kit.feature({ operations: {} }), messages: kit.uses.messages };
}

function readLastInput(request: ModelRequest | undefined): string {
  const last = request?.messages.findLast((message) => message.role === 'user');

  invariant(last !== undefined, 'the model has read nothing');

  return last.text;
}
