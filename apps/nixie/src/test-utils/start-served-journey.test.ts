import { expect, onTestFinished, spyOn, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { field } from '@heynixie/kernel';
import { readSocketPath } from '@heynixie/local-server';
import { parseLogLines } from '@heynixie/logger';
import { readRecalled } from '@heynixie/memory/test-utils';
import { HostSilentError } from '@heynixie/sandbox';
import { buildImpPort } from '@heynixie/sandbox-imp';
import { startHostImpd } from '@heynixie/sandbox-imp/test-utils';
import { openSqliteStore, restoreBackup, writeBackup } from '@heynixie/store-sqlite';
import { isRecord } from '@zgeoff/std';
import { registerTestCleanup, waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { makeStopHost } from '../loop/test-utils/make-stop-host.ts';
import { listNixieFeatures } from '../schema/list-nixie-features.ts';
import { NIXIE_ROLES } from '../start/constants.ts';
import type { NixieHost } from '../start/open-nixie-host.ts';
import { startNixieHost } from '../start/start-nixie-host.ts';
import { systemIDs } from '../start/system-ids.ts';
import { signInDevice } from '../start/test-utils/sign-in-device.ts';
import type { NixieModelDeps } from '../start/types.ts';
import { buildJourneyClock } from './build-journey-clock.ts';
import { buildSearchTurn } from './build-search-turn.ts';
import { createJourneyResponder } from './create-journey-responder.ts';
import { createTestStack } from './create-test-stack.ts';
import { readModelRequestTexts } from './read-model-request-texts.ts';
import { startMemoryJourney } from './start-memory-journey.ts';
import type { MemoryJourney } from './start-memory-journey.ts';
import { startServedJourney } from './start-served-journey.ts';
import type { ServedJourney, ServedJourneyOptions } from './start-served-journey.ts';
import { writeJourneyModel } from './write-journey-model.ts';
import type { JourneyModel, JourneyTurn } from './write-journey-model.ts';
import { writeJourneyStore } from './write-journey-store.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-served-journey-'));

  const stack = createTestStack();

  stack.defer(() => rm(folder, { recursive: true, force: true }));

  const clock = buildJourneyClock(Date.UTC(2026, 11, 16, 12));

  const store = await writeJourneyStore(folder);

  const writeModel = (turns: readonly JourneyTurn[]) => writeJourneyModel(folder, turns, stack);

  return {
    writeModel,
    socketPath: readSocketPath(store.dataPath),

    // the last message as you read it, or null for none or one that is gone
    readLast: async (journey: MemoryJourney) => {
      const read = await journey.you.act('conversation.read', {});

      const last = read.kind === 'done' ? read.value.at(-1) : undefined;

      return last?.state === 'present' ? last.text : null;
    },

    // the whole conversation as you read it, with null for a message that is gone
    readConversation: async (journey: MemoryJourney) => {
      const read = await journey.you.act('conversation.read', {});

      return read.kind === 'done'
        ? read.value.map((message) => (message.state === 'present' ? message.text : null))
        : [];
    },
    startInMemory: (model: ReturnType<typeof createJourneyResponder>) =>
      startMemoryJourney(store, { model: model.buildDirect(), clock }),

    // A model whose sandbox host answers until the test silences it.
    writeModelOnSilentHost: async (turns: readonly JourneyTurn[]) => {
      const scripted = await writeModel(turns);

      const host = { isSilent: false };

      const callHost = <T>(call: () => Promise<T>): Promise<T> =>
        host.isSilent ? Promise.reject(new HostSilentError('connection refused')) : call();

      const model: JourneyModel = {
        ...scripted,
        ports: {
          ...scripted.ports,
          openRuntime: async (settings, images, mounted) => {
            const runtime = await scripted.ports.openRuntime(settings, images, mounted);

            invariant(!('connect' in runtime), 'the scripted runtime waits for no host');

            return {
              ...runtime,
              create: (id, spec, answer) => callHost(() => runtime.create(id, spec, answer)),
              open: (id, spec, answer) => callHost(() => runtime.open(id, spec, answer)),
              ping: (signal) => callHost(() => runtime.ping(signal)),
            };
          },
        },
      };

      return { model, host };
    },

    // A model whose sandbox host is down until the test brings it back.
    writeModelOnDownHost: async (turns: readonly JourneyTurn[]) => {
      const scripted = await writeModel(turns);
      const imp = await startHostImpd();

      imp.impd.fail('system/info', {
        code: 'SERVICE_UNAVAILABLE',
        status: 503,
        message: "can't check bean42 yet",
      });

      const port = buildImpPort({ url: imp.impd.url, token: 'bean42' });
      const host = { isDown: true, tries: 0 };

      const waitForNextTry = async () => {
        const before = host.tries;

        // A try comes after two waits, the second of which starts only once the first ends. Each move
        // is the longest pause nixie leaves between two tries, so few moves reach the next one.
        await waitFor(
          () => {
            clock.advance(30_000);

            expect(host.tries).toBeGreaterThan(before);
          },
          { intervalMs: 5 },
        );
      };

      const model: JourneyModel = {
        ...scripted,
        ports: {
          ...scripted.ports,
          openRuntime: (settings, images, mounted) =>
            Promise.resolve({
              reason: 'the host refused the connection',
              connect: async () => {
                host.tries += 1;

                if (host.isDown) {
                  await port.readFeatures();
                }

                const runtime = await scripted.ports.openRuntime(settings, images, mounted);

                invariant(!('connect' in runtime), 'the scripted runtime waits for no host');

                return runtime;
              },
            }),
        },
      };

      return {
        model,

        // Lets at least 12 minutes and 5 tries pass, one try at a time, so each wait that a try or a turn
        // starts ends too. A slow try can take many minutes of the clock.
        waitThroughOutage: async () => {
          const endAtMs = clock.now() + 12 * 60_000;

          while (clock.now() < endAtMs || host.tries < 5) {
            await waitForNextTry();
          }
        },
        bringBack: async () => {
          host.isDown = false;

          await waitForNextTry();
        },
      };
    },
    readTexts: readModelRequestTexts,

    // The system prompt and the tool names of one model request.
    readPrompt: (body: string | undefined) => {
      const parsed: unknown = JSON.parse(body ?? '{}');
      const request = isRecord(parsed) ? parsed : {};
      const tools = Array.isArray(request['tools']) ? request['tools'] : [];

      return {
        system: JSON.stringify(request['system'] ?? ''),
        toolNames: tools.flatMap((tool: unknown) =>
          isRecord(tool) && typeof tool['name'] === 'string' ? [tool['name']] : [],
        ),
      };
    },

    // The starter rules allow this one, so a test of an approval writes the rule that asks.
    askBefore: async (you: MemoryJourney['you'], operation: string) => {
      const written = await you.act('rules.change', {
        kind: 'write',
        body: { name: `ask before ${operation}`, ruling: 'ask', effects: [operation] },
      });

      invariant(written.kind === 'done', `the rule ended ${written.kind}`);
    },

    readTurnRequests: async (you: ReturnType<ServedJourney['client']>) => {
      const read = await you.act('agent.transcript', { threadID: 'conversation' });

      invariant(read.kind === 'done', `the transcript read ended ${read.kind}`);

      return read.value.map((record) => record.kind).filter((kind) => kind.startsWith('request-'));
    },

    waitForModelWait: async (you: ReturnType<ServedJourney['client']>) => {
      const controller = new AbortController();

      const seen = { isWaiting: false };

      const stream = await you.follow({ previews: true }, { signal: controller.signal });

      for await (const event of stream) {
        if (event.kind === 'preview' && event.preview.kind === 'model-wait') {
          seen.isWaiting = true;
          break;
        }
      }

      controller.abort();

      invariant(seen.isWaiting, 'the feed ended before the turn waited for its model');
    },

    // Waits until nixie's status shows that the sandbox host fails. The clock moves by 5 seconds at
    // most, past the short rests between two pings, so a late ping still fails the test.
    waitForHostFailing: async (you: ReturnType<ServedJourney['client']>) => {
      const endAtMs = clock.now() + 5000;

      await waitFor(async () => {
        if (clock.now() < endAtMs) {
          clock.advance(1000);
        }

        const status = await you.act('kernel.status', {});

        expect(JSON.stringify(status)).toContain('sandboxes.host');
      });
    },

    startOnDisk: async (model: NixieModelDeps, deviceName: string) => {
      const started = await startNixieHost(
        { ...store, homeZone: 'UTC' },
        { clock, ids: systemIDs, log: () => {}, model },
      );

      invariant(started.kind === 'started', 'nixie started');

      const stop = makeStopHost({ nixie: started.nixie });

      stack.defer(stop);

      const device = await signInDevice(started.nixie, deviceName);

      return { you: started.nixie.youOn(device.sessionID), stop };
    },

    // Waits until the conversation holds as many messages.
    waitForMessages: (you: NixieHost['you'], count: number) =>
      waitFor(async () => {
        const read = await you.act('conversation.read', {});

        const messages = read.kind === 'done' ? read.value : [];

        expect(messages).toHaveLength(count);
      }),

    // Backs up the store of a nixie that has stopped, and restores that backup over it.
    restoreStore: async () => {
      const paths = {
        dataPath: store.dataPath,
        filesDir: null,
        rootKeyPath: null,
        listKeptFiles: () => Promise.resolve([]),
      };

      const saved = join(folder, 'saved');

      const opened = await openSqliteStore(store.dataPath, { log: () => {} });

      invariant(opened.kind === 'opened', `the store did not open: ${opened.kind}`);

      try {
        const written = await writeBackup(opened.store, {
          ...paths,
          clock,
          ids: systemIDs,
          folder: saved,
        });

        invariant(written.kind === 'written', `the backup ended ${written.kind}`);
      } finally {
        await opened.store.close();
      }

      const restored = await restoreBackup({
        features: listNixieFeatures(),
        roles: NIXIE_ROLES,
        ...paths,
        clock,
        from: saved,
        isConfirmed: true,
        warn: () => {},
        log: () => {},
      });

      invariant(restored.kind === 'restored', `the restore ended ${restored.kind}`);
    },

    // The clock every nixie in the test reads, pinned so the dates are the same on every run.
    clock,
    start: async (port: number, options: ServedJourneyOptions = {}) => {
      const served = await startServedJourney(store, port, { clock, ...options });

      stack.defer(async () => {
        await served.stop();
      });

      return served;
    },
  };
}

test('it closes the host socket when the wait for a serving address expires during startup', async () => {
  const now = performance.now.bind(performance);
  let offsetMs = 0;
  const clock = spyOn(performance, 'now');

  const restore = registerTestCleanup(() => {
    clock.mockRestore();
  });

  try {
    clock.mockImplementation(() => now() + offsetMs);

    const ctx = await setupTest();
    const model = await ctx.writeModel([]);

    await expect(
      ctx.start(0, {
        model: {
          ...model,
          ports: {
            ...model.ports,
            openRuntime: (...args) => {
              // The listener is open, but the host has yet to announce its address.
              offsetMs = 60_000;

              return model.ports.openRuntime(...args);
            },
          },
        },
      }),
    ).rejects.toThrow(/timed out .*nixie does not serve yet/u);

    expect(existsSync(ctx.socketPath)).toBe(false);
  } finally {
    restore();
  }
});

test("it keeps the model's held notebook_retire open across a restart, runs it once you approve on the restarted nixie, and tells the model once", async () => {
  const ctx = await setupTest();

  const model = createJourneyResponder([
    buildSearchTurn(['notebook_retire']),
    () => ({
      blocks: [
        {
          type: 'tool_use',
          id: 'toolu_write',
          name: 'notebook_write',
          input: { title: 'Onion sets', body: 'Plant the onion sets in April.' },
        },
      ],
      stopReason: 'tool_use',
    }),
    (body) => ({
      blocks: [
        {
          type: 'tool_use',
          id: 'toolu_retire',
          name: 'notebook_retire',
          input: {
            noteID: /"noteID":"(?<id>\w+)"/u.exec(ctx.readTexts(body).join(''))?.groups?.['id'],
          },
        },
      ],
      stopReason: 'tool_use',
    }),
    () => ({
      blocks: [{ type: 'text', text: 'The retire waits for your approval.' }],
      stopReason: 'end_turn',
    }),
    () => ({
      blocks: [{ type: 'text', text: 'The onion note is retired.' }],
      stopReason: 'end_turn',
    }),
    () => ({ blocks: [{ type: 'text', text: 'Noted.' }], stopReason: 'end_turn' }),
  ]);

  const first = await ctx.startInMemory(model);

  await ctx.askBefore(first.you, 'notebook.retire');

  await first.you.act('conversation.post', {
    text: 'Note the onion sets, then retire it.',
  });

  await waitFor(async () => {
    const texts = await ctx.readConversation(first);

    expect(texts.at(-1)).toBe('The retire waits for your approval.');
  });

  const second = await first.restart();

  const question = await waitFor(async () => {
    const open = await second.you.act('kernel.questions', { state: 'open' });

    const [held] = open.kind === 'done' ? open.value : [];

    invariant(
      held?.description.kind === 'drawn',
      'the held retire has no question after the restart',
    );

    return { ...held, description: held.description };
  });

  const listedBefore = await second.you.act('notebook.list', { include: 'all' });

  const answered = await second.you.act('kernel.answer', {
    questionID: question.id,
    choice: 'approve',
    seenDescriptionVersion: question.description.version,
  });

  await waitFor(async () => {
    const texts = await ctx.readConversation(second);

    expect(texts.at(-1)).toBe('The onion note is retired.');
  });

  await second.you.act('conversation.post', { text: 'Thanks.' });

  const conversation = await waitFor(async () => {
    const texts = await ctx.readConversation(second);

    expect(texts.at(-1)).toBe('Noted.');

    return texts;
  });

  const listedAfter = await second.you.act('notebook.list', { include: 'all' });

  const notice = 'Your human approved it at ';

  expect({
    states: [listedBefore, listedAfter].map((listed) =>
      listed.kind === 'done'
        ? listed.value.notes.map((note) => [note.title, note.isRetired])
        : null,
    ),
    answered: answered.kind === 'done' ? answered.value.kind : answered.kind,
    conversation,
    requests: model.requests.length,
    noticeInReply: ctx.readTexts(model.requests[4] ?? '{"messages":[]}'),
    noticesInLast: (model.requests[5] ?? '').split(notice).length - 1,
    newest: ctx.readTexts(model.requests[5] ?? '{"messages":[]}'),
  }).toStrictEqual({
    states: [[['Onion sets', false]], [['Onion sets', true]]],
    answered: 'answered',
    conversation: [
      'Note the onion sets, then retire it.',
      'The retire waits for your approval.',
      'The onion note is retired.',
      'Thanks.',
      'Noted.',
    ],
    requests: 6,
    noticeInReply: [expect.stringContaining(notice)],
    noticesInLast: 1,
    newest: [expect.stringMatching(/^<owner-message [^>]+>\nThanks\.\n<\/owner-message>$/u)],
  });
});

test('it keeps the signed-in identity and uses the sign-in rule after reopening the store', async () => {
  const ctx = await setupTest();
  const first = await ctx.start(0);
  const laptop = await first.enrol('Laptop');
  const signedIn = await first.client(laptop.token).session.current({});

  await first.stop();

  const second = await ctx.start(first.port);

  const client = second.client(laptop.token);

  const reopened = await client.session.current({});

  const signInRule = await client.act('rules.test', {
    draft: { body: { name: 'Unused limit', ruling: 'deny', effects: ['nothing.matches'] } },
    action: {
      operation: 'devices.enrol',
      askedBy: 'sign-in',
      input: {},
      impact: { changesData: true, undoable: false, widensAccess: false, destinations: [] },
    },
  });

  const desk = await second.enrol('Desk');
  const enrolled = await second.client(desk.token).session.current({});

  expect(reopened).toStrictEqual({
    ...signedIn,
    sessionID: laptop.sessionID,
    sessionKind: 'app',
    deviceName: 'Laptop',
    lock: { ...signedIn.lock, nowMs: expect.any(Number) },
  });

  expect(signInRule).toMatchObject({ kind: 'done', value: { current: { kind: 'allow' } } });

  expect(enrolled).toStrictEqual({
    ...reopened,
    sessionID: desk.sessionID,
    deviceName: 'Desk',
    lock: { ...reopened.lock, nowMs: expect.any(Number) },
  });
});

test('it lets a signed-in device approve a held action after nixie restarts on the same port', async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    () => ({
      blocks: [
        {
          type: 'tool_use',
          id: 'toolu_write',
          name: 'notebook_write',
          input: { title: 'Leeks', body: 'Water them.' },
        },
      ],
      stopReason: 'tool_use',
    }),
    () => ({ blocks: [{ type: 'text', text: 'It waits for you.' }], stopReason: 'end_turn' }),
    () => ({ blocks: [{ type: 'text', text: 'It is written.' }], stopReason: 'end_turn' }),
  ]);

  const first = await ctx.start(0, { model });
  const laptop = await first.enrol('Laptop');

  const before = first.client(laptop.token);

  await before.act('rules.change', {
    kind: 'write',
    body: { name: 'ask before a write', ruling: 'ask', effects: ['notebook.write'] },
  });

  await before.act('conversation.post', { text: 'Write a note to water the leeks.' });

  await waitFor(() => {
    expect(model.requests).toHaveLength(2);
  });

  await first.stop();

  const second = await ctx.start(first.port, { model });

  const after = second.client(laptop.token);

  const open = await after.act('kernel.questions', { state: 'open' });

  const [held] = open.kind === 'done' ? open.value : [];

  invariant(held?.description.kind === 'drawn', 'the held write has no question');

  const answered = await after.act('kernel.answer', {
    questionID: held.id,
    choice: 'approve',
    seenDescriptionVersion: held.description.version,
  });

  const listed = await after.act('notebook.list', { include: 'all' });

  await waitFor(() => {
    expect(model.requests).toHaveLength(3);
  });

  await waitFor(async () => {
    const read = await after.act('conversation.read', {});

    const last = read.kind === 'done' ? read.value.at(-1) : undefined;

    expect(last).toMatchObject({ text: 'It is written.' });
  });

  invariant(listed.kind === 'done', 'the notebook did not open');

  const [note] = listed.value.notes;

  invariant(note, 'the approved write left no note');

  expect({
    port: second.port,
    answered,
    notes: listed.value.notes.map((one) => [one.title, one.isRetired]),
  }).toStrictEqual({
    port: first.port,
    answered: {
      kind: 'done',
      actionID: expect.any(String),
      value: {
        kind: 'answered',
        result: {
          kind: 'done',
          actionID: held.actionID,
          value: { noteID: note.noteID, shortID: note.shortID, version: 1 },
          sources: [{ type: 'notebook.note', id: note.noteID }],
        },
      },
    },
    notes: [['Leeks', false]],
  });
});

test('it brings a memory into the index of the model request after a restart, and recalls nothing once you forget it', async () => {
  const ctx = await setupTest();

  const model = createJourneyResponder([
    () => ({
      blocks: [{ type: 'text', text: 'Your bees are at the mark.' }],
      stopReason: 'end_turn',
    }),
  ]);

  const first = await ctx.startInMemory(model);

  const remembered = await first.assistant.act('memory.remember', {
    text: 'You keep bees at HIVE-MARK-91.',
    subject: 'owner',
    gist: 'bees at HIVE-MARK-91',
    topic: 'Garden/Bees',
    sourceIDs: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }],
  });

  invariant(remembered.kind === 'done', `the remember ended ${remembered.kind}`);

  const second = await first.restart();

  const you = second.you;

  await you.act('conversation.post', { text: 'Where are my bees?' });

  await waitFor(async () => {
    const last = await ctx.readLast(second);

    expect(last).toBe('Your bees are at the mark.');
  });

  await you.act('memory.forget', {
    items: [{ itemID: remembered.value.itemID, version: 1, state: 'active' }],
  });

  const after = await you.act('memory.recall', {});

  expect({
    indexAfterRestart: (model.requests[0] ?? '').includes(
      `[${remembered.value.shortID}] bees at HIVE-MARK-91`,
    ),
    recalled: readRecalled(after).items,
    requests: model.requests.length,
  }).toStrictEqual({ indexAfterRestart: true, recalled: [], requests: 1 });
});

test("it streams the model's reply word by word to a client following the served live stream", async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    () => ({
      blocks: [
        { type: 'text', text: 'Dusk ' },
        { type: 'text', text: 'suits ' },
        { type: 'text', text: 'tomatoes.' },
      ],
      stopReason: 'end_turn',
    }),
  ]);

  const served = await ctx.start(0, { model });
  const laptop = await served.enrol('Laptop');

  const you = served.client(laptop.token);

  const controller = new AbortController();

  const stream = await you.follow({ previews: true }, { signal: controller.signal });

  const previews: unknown[] = [];
  const kinds: string[] = [];

  const done = (async () => {
    try {
      for await (const event of stream) {
        kinds.push(event.kind);

        if (event.kind === 'preview') {
          previews.push(event.preview);
        }
      }
    } catch {
      // nixie stops before this test's own cleanup, which resets the stream
    }
  })();

  onTestFinished(async () => {
    controller.abort();

    await done;
  });

  await waitFor(() => {
    expect(kinds).toContain('opened');
  });

  await you.act('conversation.post', { text: 'When to water?' });

  await waitFor(() => {
    expect(previews.at(-1)).toMatchObject({ kind: 'turn-ended' });
  });

  const saved = await you.act('conversation.read', {});

  const messageID = saved.kind === 'done' ? saved.value.at(-1)?.messageID : undefined;

  expect(messageID).toBeString();

  expect(previews).toStrictEqual([
    { kind: 'turn-started', threadID: 'conversation', turnID: expect.any(String) },
    {
      kind: 'text-delta',
      messageID,
      threadID: 'conversation',
      turnID: expect.any(String),
      text: 'Dusk ',
    },
    {
      kind: 'text-delta',
      messageID,
      threadID: 'conversation',
      turnID: expect.any(String),
      text: 'suits ',
    },
    {
      kind: 'text-delta',
      messageID,
      threadID: 'conversation',
      turnID: expect.any(String),
      text: 'tomatoes.',
    },
    {
      kind: 'turn-ended',
      threadID: 'conversation',
      turnID: expect.any(String),
      outcome: 'finished',
    },
  ]);
});

test('it tells the model how long nixie was off while a trigger came due', async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    () => ({ blocks: [{ type: 'text', text: 'Water the beans.' }], stopReason: 'end_turn' }),
  ]);

  const first = await ctx.start(0, { model });
  const laptop = await first.enrol('Laptop');

  await first.client(laptop.token).act('threads.wait', {
    threadID: 'conversation',
    note: 'water the beans',
    when: { on: 'time.at', match: { at: ctx.clock.now() + 3_600_000 } },
  });

  await first.stop();

  ctx.clock.advance(7_200_000);

  await ctx.start(0, { model });

  await waitFor(() => {
    expect(model.requests).toHaveLength(1);
  });

  expect(model.requests[0]).toContain('You were held from 12:00 to 14:00 (2 h).');
});

test("it shows the model the owner name and wakes the idle conversation with the owner's time, once the heartbeat you set has passed", async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    () => ({ blocks: [{ type: 'text', text: 'Hello.' }], stopReason: 'end_turn' }),
    () => ({ blocks: [{ type: 'text', text: 'Nothing is due.' }], stopReason: 'end_turn' }),
  ]);

  const served = await ctx.start(0, {
    model: {
      ...model,
      env: {
        ...model.env,
        NIXIE_OWNER_NAME: 'Robin Ashgrove',
        NIXIE_OWNER_ZONE: 'Australia/Sydney',
      },
    },
  });

  const laptop = await served.enrol('Laptop');

  const you = served.client(laptop.token);

  await you.act('conversation.post', { text: 'Hi.' });

  await waitFor(async () => {
    const read = await you.act('conversation.read', {});

    const messages = read.kind === 'done' ? read.value : [];

    expect(messages).toHaveLength(2);
  });

  const set = await you.act('conversation.set-heartbeat', {
    threadID: field.id('conversation.thread').parse(CONVERSATION_THREAD_ID),
    minutes: 15,
  });

  invariant(set.kind === 'done', 'the heartbeat was set');

  ctx.clock.advance(921_000);

  await waitFor(() => {
    expect(model.requests).toHaveLength(2);
  });

  const first = ctx.readPrompt(model.requests[0]);
  const woken = ctx.readPrompt(model.requests[1]);

  // the clock starts at 12:00 UTC, which is 23:00 in Sydney
  expect({
    heard: ctx.readTexts(model.requests[0] ?? '{"messages":[]}'),
    namesOwner: first.system.includes('Robin Ashgrove'),
    woke: ctx.readTexts(model.requests[1] ?? '{"messages":[]}'),
    canEndSilently: woken.toolNames.includes('turn_end_silently'),
  }).toStrictEqual({
    heard: [
      expect.stringMatching(
        /^<owner-message id="\w+" from="Robin Ashgrove" sent="[^"]+" session="Laptop">\nHi\.\n<\/owner-message>$/u,
      ),
    ],
    namesOwner: true,
    woke: [
      expect.stringMatching(
        /^<system-message type="heartbeat" id="(?<id>[^"]+)" at="[^"]+, 23:15, Sydney">\n15 minutes have passed\. This turn is your own\. You can use it however you like, including ending it silently\.\n<\/system-message id="\k<id>">$/u,
      ),
    ],
    canEndSilently: true,
  });
});

test('it starts while the sandbox host is down, shows what keeps failing without its token, and answers the waiting message once the host is back after 12 minutes', async () => {
  const ctx = await setupTest();

  const down = await ctx.writeModelOnDownHost([
    () => ({ blocks: [{ type: 'text', text: 'The leeks went in.' }], stopReason: 'end_turn' }),
  ]);

  const served = await ctx.start(0, { model: down.model });
  const laptop = await served.enrol('Laptop');

  const you = served.client(laptop.token);

  const readTexts = async () => {
    const read = await you.act('conversation.read', {});

    return read.kind === 'done'
      ? read.value.map((message) => (message.state === 'present' ? message.text : null))
      : [];
  };

  const readStatus = async () => {
    const status = await you.act('kernel.status', {});

    return JSON.stringify(status);
  };

  await you.act('conversation.post', { text: 'Which bed did I plant?' });
  await ctx.waitForModelWait(you);
  await down.waitThroughOutage();

  // A page that opens partway through the outage.
  const controller = new AbortController();

  const stream = await you.follow({ previews: true }, { signal: controller.signal });

  const previews: string[] = [];

  const following = (async () => {
    try {
      for await (const event of stream) {
        if (event.kind === 'preview') {
          const preview = event.preview;
          const waitsFor = preview.kind === 'model-wait' ? preview.waitsFor.kind : null;
          const shown = waitsFor === null ? preview.kind : `waits for ${waitsFor}`;

          previews.push(shown);
        }
      }
    } catch {
      // nixie stops before this test's own cleanup, which resets the stream
    }
  })();

  onTestFinished(async () => {
    controller.abort();

    await following;
  });

  await waitFor(() => {
    expect(previews).toContain('waits for sandbox-host');
  });

  const failing = await readStatus();
  const whileDown = await readTexts();
  const requestsWhileDown = await ctx.readTurnRequests(you);

  await down.bringBack();

  await waitFor(async () => {
    const status = await readStatus();

    expect(status).not.toInclude('sandboxes.host');
  });

  // The longest wait before the turn looks for its model again.
  ctx.clock.advance(60_000);

  const answered = await waitFor(async () => {
    const texts = await readTexts();

    expect(texts.length).toBeGreaterThan(1);

    return texts;
  });

  const requests = await ctx.readTurnRequests(you);

  expect({
    failing,
    whileDown,
    requestsWhileDown,
    answered,
    requests,
    previews: previews.filter((kind) => kind !== 'text-delta'),
    printed: parseLogLines(served.lines.join('\n')).filter(
      (line) => line['worker'] === 'sandboxes.host',
    ),
  }).toStrictEqual({
    failing: expect.stringContaining("can't check [secret removed] yet"),
    whileDown: ['Which bed did I plant?'],
    requestsWhileDown: [],
    answered: ['Which bed did I plant?', 'The leeks went in.'],
    requests: ['request-started'],
    previews: ['turn-started', 'waits for sandbox-host', 'retry-wait-ended', 'turn-ended'],
    printed: [
      {
        event: 'kernel.worker_failed',
        level: 'warn',
        worker: 'sandboxes.host',
        error: 'ORPCError',
        code: 'SERVICE_UNAVAILABLE',
      },
      { event: 'kernel.worker_recovered', worker: 'sandboxes.host' },
    ],
  });
});

test('it notices that the sandbox host went away with nobody using it, and answers the message that waited once the host is back', async () => {
  const ctx = await setupTest();

  const hosted = await ctx.writeModelOnSilentHost([
    () => ({ blocks: [{ type: 'text', text: 'The leeks went in.' }], stopReason: 'end_turn' }),
    () => ({ blocks: [{ type: 'text', text: 'The peas went in.' }], stopReason: 'end_turn' }),
  ]);

  const served = await ctx.start(0, { model: hosted.model });
  const laptop = await served.enrol('Laptop');

  const you = served.client(laptop.token);

  const readTexts = async () => {
    const read = await you.act('conversation.read', {});

    return read.kind === 'done'
      ? read.value.map((message) => (message.state === 'present' ? message.text : null))
      : [];
  };

  await you.act('conversation.post', { text: 'Which bed did I plant?' });

  await waitFor(async () => {
    const texts = await readTexts();

    expect(texts).toHaveLength(2);
  });

  hosted.host.isSilent = true;

  // The next ping comes within a minute, and nothing else asks the host.
  ctx.clock.advance(60_000);

  await ctx.waitForHostFailing(you);
  await you.act('conversation.post', { text: 'And after that?' });
  await ctx.waitForModelWait(you);

  const whileSilent = await readTexts();

  hosted.host.isSilent = false;

  // After a failed ping the host's worker rests twice, 30 seconds at most, and starts the second
  // rest only once a move ends the first, so each look moves the clock by the longest rest.
  await waitFor(async () => {
    ctx.clock.advance(30_000);

    const status = await you.act('kernel.status', {});

    expect(JSON.stringify(status)).not.toContain('sandboxes.host');
  });

  // The longest wait before the turn looks again.
  ctx.clock.advance(60_000);

  const answered = await waitFor(async () => {
    const texts = await readTexts();

    expect(texts).toHaveLength(4);

    return texts;
  });

  expect({ whileSilent, answered }).toStrictEqual({
    whileSilent: ['Which bed did I plant?', 'The leeks went in.', 'And after that?'],
    answered: [
      'Which bed did I plant?',
      'The leeks went in.',
      'And after that?',
      'The peas went in.',
    ],
  });
});

test('it answers an ordinary thread once the sandbox host returns after 12 minutes', async () => {
  const ctx = await setupTest();

  const opening = 'Compare three kettles for the quietest.';
  const answer = 'The copper kettle is quietest.';

  const down = await ctx.writeModelOnDownHost([
    () => ({ blocks: [{ type: 'text', text: answer }], stopReason: 'end_turn' }),
  ]);

  const served = await ctx.start(0, { model: down.model });
  const laptop = await served.enrol('Laptop');

  const you = served.client(laptop.token);

  const created = await you.act('conversation.create-thread', { message: opening });

  invariant(created.kind === 'done', JSON.stringify(created));

  const readThread = async () => {
    const read = await you.act('conversation.read-thread', { threadID: created.value.threadID });

    invariant(read.kind === 'done', JSON.stringify(read));

    return read.value.messages.map((message) => message.text);
  };

  await down.waitThroughOutage();

  const whileDown = await readThread();

  await down.bringBack();

  await waitFor(async () => {
    const status = await you.act('kernel.status', {});

    expect(JSON.stringify(status)).not.toInclude('sandboxes.host');
  });

  ctx.clock.advance(60_000);

  const afterwards = await waitFor(async () => {
    const messages = await readThread();

    expect(messages).toContain(answer);

    return messages;
  });

  expect({ whileDown, afterwards }).toStrictEqual({
    whileDown: [opening],
    afterwards: [opening, answer],
  });
});

test.each([
  {
    why: 'NIXIE_EGRESS_DENY covers it',
    env: { NIXIE_EGRESS_DENY: '127.0.0.0/8' },
    reason: 'which is in a denied range',
  },
  {
    why: 'NIXIE_LOCAL_ORIGINS leaves it out',
    env: { NIXIE_LOCAL_ORIGINS: 'http://localhost:9' },
    reason: 'which is not a public address',
  },
])(
  'it sends a model on this machine nothing when $why, ends the turn with the reason, and tries no more',
  async (row) => {
    const ctx = await setupTest();

    const model = await ctx.writeModel([
      () => ({ blocks: [{ type: 'text', text: 'Hello.' }], stopReason: 'end_turn' }),
    ]);

    const served = await ctx.start(0, { model: { ...model, env: { ...model.env, ...row.env } } });
    const laptop = await served.enrol('Laptop');

    const you = served.client(laptop.token);

    await you.act('conversation.post', { text: 'Hi.' });

    const readRecords = async () => {
      const read = await you.act('agent.transcript', { threadID: 'conversation' });

      return read.kind === 'done' ? read.value : [];
    };

    await waitFor(async () => {
      const records = await readRecords();

      expect(records.map((record) => record.kind)).toContain('turn-ended');
    });

    // Past the longest wait before a retry.
    ctx.clock.advance(60 * 60_000);

    // The message that a later turn would answer first, so its end shows that no retry came before it.
    await you.act('conversation.post', { text: 'And now?' });

    const records = await waitFor(async () => {
      const found = await readRecords();

      expect(found.filter((record) => record.kind === 'turn-ended')).toHaveLength(2);

      return found;
    });

    const ends = records.filter((record) => record.kind === 'request-ended');

    expect({ texts: ends.map((record) => record.text), requests: model.requests }).toStrictEqual({
      texts: [expect.stringContaining(row.reason), expect.stringContaining(row.reason)],
      requests: [],
    });
  },
);

test('it begins no model request while one of your rules denies models.step, and shows the place as refused', async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    () => ({ blocks: [{ type: 'text', text: 'Hello.' }], stopReason: 'end_turn' }),
  ]);

  const served = await ctx.start(0, { model });
  const laptop = await served.enrol('Laptop');

  const you = served.client(laptop.token);

  const written = await you.act('rules.change', {
    kind: 'write',
    body: { name: 'no model', ruling: 'deny', effects: ['models.step'] },
  });

  await you.act('conversation.post', { text: 'Hi.' });

  const refused = await waitFor(async () => {
    const read = await you.act('kernel.status', {});

    const places = read.kind === 'done' ? read.value.refusedPlaces : [];

    expect(places).not.toBeEmpty();

    return places.map((place) => ({ work: place.work, origin: place.origin }));
  });

  const requests = await ctx.readTurnRequests(you);

  expect({ written: written.kind, refused, requests, sent: model.requests }).toStrictEqual({
    written: 'done',
    refused: [{ work: 'models.step', origin: model.origin }],
    requests: [],
    sent: [],
  });
});

test('it answers you in the conversation once you resume a restored store, and asks the model nothing before', async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    () => ({ blocks: [{ type: 'text', text: 'Sow them in April.' }], stopReason: 'end_turn' }),
  ]);

  await ctx.restoreStore();

  const restored = await ctx.start(0, { model });
  const laptop = await restored.enrol('Laptop');

  const you = restored.client(laptop.token);

  await you.act('conversation.post', { text: 'When do I sow the peas?' });

  const status = await you.act('kernel.status', {});

  invariant(status.kind === 'done', `the status read ended ${status.kind}`);

  const holds = status.value.holds.map((hold) => hold.reason);
  const held = model.requests.length;

  await you.act('kernel.resume', {});

  const texts = await waitFor(async () => {
    const read = await you.act('conversation.read', {});

    const messages = read.kind === 'done' ? read.value : [];

    expect(messages).toHaveLength(2);

    return messages.map((message) => (message.state === 'present' ? message.text : null));
  });

  expect({ texts, holds, held }).toStrictEqual({
    texts: ['When do I sow the peas?', 'Sow them in April.'],
    holds: ['kernel.restored'],
    held: 0,
  });
});

test('it keeps a message forgotten and the note of a fired trigger through a backup and its restore', async () => {
  const ctx = await setupTest();

  const model = createJourneyResponder([
    () => ({
      blocks: [
        {
          type: 'tool_use',
          id: 'toolu_set',
          name: 'triggers_set',
          input: {
            note: 'Water the beans',
            when: { on: 'time.at', match: { at: '2026-12-16T14:00:00.000Z' } },
          },
        },
      ],
      stopReason: 'tool_use',
    }),
    () => ({ blocks: [{ type: 'text', text: 'I will come back.' }], stopReason: 'end_turn' }),
    () => ({ blocks: [{ type: 'text', text: 'The beans are dry.' }], stopReason: 'end_turn' }),
  ]);

  const direct = model.buildDirect();

  const first = await ctx.startOnDisk(direct, 'Laptop');
  const posted = await first.you.act('conversation.post', { text: 'Tell me at two.' });

  invariant(posted.kind === 'done', `the post ended ${posted.kind}`);

  await ctx.waitForMessages(first.you, 2);

  ctx.clock.advance(2 * 3_600_000);

  await ctx.waitForMessages(first.you, 4);
  await first.you.act('conversation.forget', { messageID: posted.value.messageID });
  await first.stop();
  await ctx.restoreStore();

  const second = await ctx.startOnDisk(direct, 'Tablet');
  const read = await second.you.act('conversation.read', {});

  const messages = read.kind === 'done' ? read.value : [];

  expect(
    messages.map((message) => (message.state === 'present' ? message.text : message.state)),
  ).toStrictEqual([
    'forgotten',
    'I will come back.',
    expect.stringContaining('Water the beans'),
    'The beans are dry.',
  ]);
});

test('it tells the assistant once that nixie was restored, at your next message, and asks the model nothing before it', async () => {
  const ctx = await setupTest();

  const model = createJourneyResponder([
    () => ({ blocks: [{ type: 'text', text: 'Sow them in April.' }], stopReason: 'end_turn' }),
    () => ({ blocks: [{ type: 'text', text: 'We spoke of peas.' }], stopReason: 'end_turn' }),
    () => ({ blocks: [{ type: 'text', text: 'You are welcome.' }], stopReason: 'end_turn' }),
  ]);

  const waitForRequests = (count: number) =>
    waitFor(() => {
      expect(model.requests).toHaveLength(count);
    });

  const direct = model.buildDirect();

  const first = await ctx.startOnDisk(direct, 'Laptop');

  const before = first.you;

  await before.act('conversation.post', { text: 'When do I sow the peas?' });
  await ctx.waitForMessages(before, 2);
  await first.stop();
  await ctx.restoreStore();

  const second = await ctx.startOnDisk(direct, 'Tablet');

  const you = second.you;

  await you.act('kernel.resume', {});

  const asked = model.requests.length;

  await you.act('conversation.post', { text: 'Where were we?' });
  await ctx.waitForMessages(you, 4);
  await you.act('conversation.post', { text: 'Thanks.' });

  await waitForRequests(3);

  await ctx.waitForMessages(you, 6);

  const told = model.requests.map(
    (request) => JSON.stringify(request).split('nixie was restored from a backup').length - 1,
  );

  const messages = model.requests.map((request) => readModelRequestTexts(request).join('\n'));

  expect({ asked, told, messages }).toStrictEqual({
    asked: 1,
    told: [0, 1, 1],
    messages: [
      expect.stringMatching(/session="Laptop"[^]*When do I sow the peas/u),
      expect.stringMatching(/session="Tablet"[^]*Where were we/u),
      expect.stringMatching(/session="Tablet"[^]*Thanks/u),
    ],
  });
});
