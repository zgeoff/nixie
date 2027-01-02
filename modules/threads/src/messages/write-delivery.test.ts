import { expect, test } from 'bun:test';
import { createKernelPorts, defineFeature, field } from '@heynixie/kernel';
import type { Actor, EventEnvelope, WiredReadPort } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { z } from 'zod';
import type { ThreadsOptions } from '../service/types.ts';
import { buildDesk } from '../test-utils/build-desk.ts';
import { buildScript } from '../test-utils/build-script.ts';
import { threads } from '../threads.ts';
import type {
  Delivery,
  FileRefusal,
  GiveFiles,
  GivenFiles,
  Message,
  ReferencedMessage,
  Text,
} from '../types.ts';
import { text } from './own-types.ts';

async function setupTest(times = 4) {
  const kernelPorts = createKernelPorts();
  const user: Actor = { id: 'user', label: 'User' };
  const given: GivenFiles[] = [];
  const answer: { refusal: FileRefusal | null } = { refusal: null };

  const giveFiles: GiveFiles = (_wired, request) => {
    given.push(request);

    return Promise.resolve(answer.refusal);
  };

  const buildService = (options: Pick<ThreadsOptions, 'giveFiles'>) =>
    threads.create({
      capability: kernelPorts.capability,
      worker: 'assistant',
      isUserMessage: (id) => id === user.id,
      operationsFor: () => [],
      isKindNamed: () => true,
      wakeLimit: { times },
      ...options,
    });

  const desk = buildDesk({ model: buildScript({}) });

  const first = await startTestHost({
    ports: kernelPorts,
    features: [desk.feature],
    services: [buildService({ giveFiles })],
    actors: [user, { id: 'assistant', label: 'Assistant' }],
  });

  await first.write(desk.feature, async (tx) => {
    await desk.work.open(tx.wired, { id: 'home', cause: [] });
    await desk.work.open(tx.wired, { id: 'job', cause: [] });
  });

  const running = { host: first };

  return {
    user,
    given,
    answer,

    // Starts nixie again with no giveFiles, as a distribution without the files service does.
    restartWithoutFiles: async () => {
      running.host = await running.host.restart([desk.feature], [buildService({})]);
    },
    runStep: () => running.host.runWorker('threads.desk-1'),
    readTranscript: () => running.host.read(desk.feature, (tx) => desk.readTranscript(tx, 'home')),
    forget: (messageID: string) =>
      running.host.write(desk.feature, (tx) => desk.work.forgetMessage(tx.wired, 'job', messageID)),
    sendHome: (delivery: Delivery<Text>) =>
      running.host.write(desk.feature, (tx) =>
        desk.messages.deliver(tx.wired, 'home', 'text', delivery),
      ),
    readSent: () =>
      running.host.read(desk.feature, (tx) => desk.work.readRecord(tx.wired, 'job', { limit: 10 })),
    sendText: (delivery: Delivery<Text>) =>
      running.host.write(desk.feature, (tx) =>
        desk.messages.deliver(tx.wired, 'job', 'text', delivery),
      ),
    sendNote: () =>
      running.host.write(desk.feature, (tx) =>
        desk.messages.deliver(tx.wired, 'job', 'note', {
          key: 'note-1',
          value: { words: 'water the beans', dueAtMs: 9 },

          wake: true,
        }),
      ),
    readRecord: async () => {
      const page = await running.host.read(desk.feature, (tx) =>
        desk.work.readRecord(tx.wired, 'job', { limit: 10 }),
      );

      return page.map((message) => message.value);
    },
  };
}

test('it gives the files of a text as the feature that sends it, when it names nobody else', async () => {
  const ctx = await setupTest();

  const value = { text: 'look', fileIDs: ['file-1'] };

  const sent = await ctx.sendText({ key: 'look', value, wake: true });

  expect({ sent, given: ctx.given }).toStrictEqual({
    sent: { kind: 'accepted', messageID: expect.any(String), wakes: true },
    given: [
      {
        schema: z.toJSONSchema(text.value),
        value,
        threadID: 'job',
        message: {
          type: 'threads.message',
          id: sent.kind === 'accepted' ? sent.messageID : '',
        },
        from: { kind: 'feature', name: 'desk' },
      },
    ],
  });
});

test('it gives the files of a text as the thread that sends it', async () => {
  const ctx = await setupTest();

  await ctx.sendText({
    key: 'look',
    value: { text: 'look', fileIDs: ['file-1'] },
    wake: true,
    from: { thread: 'home' },
  });

  expect(ctx.given.map((request) => request.from)).toStrictEqual([
    { kind: 'thread', threadID: 'home' },
  ]);
});

test('it keeps the thread a message tells of, and takes it for no sender', async () => {
  const ctx = await setupTest();

  const plain = { value: { text: 'look' }, wake: true };

  await ctx.sendText({ ...plain, key: 'none' });
  await ctx.sendText({ ...plain, key: 'about', about: 'shed' });

  const messages = await ctx.readSent();

  expect(messages.map((message) => [message.from, message.about])).toStrictEqual([
    [{ kind: 'feature', name: 'desk' }, undefined],
    [{ kind: 'feature', name: 'desk' }, 'shed'],
  ]);
});

test('it gives the files of a text as the action that sends it', async () => {
  const ctx = await setupTest();

  const action = { id: 'action-1', actor: ctx.user, cause: [] };

  await ctx.sendText({
    key: 'look',
    value: { text: 'look', fileIDs: ['file-1'] },
    wake: true,
    from: { action },
  });

  expect(ctx.given.map((request) => request.from)).toStrictEqual([{ kind: 'action', action }]);
});

test('it gives the files of the thread that the feature names in its place', async () => {
  const ctx = await setupTest();

  await ctx.sendText({
    key: 'look',
    value: { text: 'look', fileIDs: ['file-1'] },
    wake: true,
    givenBy: 'home',
  });

  expect(ctx.given.map((request) => request.from)).toStrictEqual([
    { kind: 'thread', threadID: 'home' },
  ]);
});

test.each(['no-file', 'too-many-files'] as const)(
  'it keeps nothing of a text whose files are refused with %s, and answers why',
  async (kind) => {
    const ctx = await setupTest();

    ctx.answer.refusal = { kind, fileID: 'file-1' };

    const sent = await ctx.sendText({
      key: 'look',
      value: { text: 'look', fileIDs: ['file-1'] },
      wake: true,
    });

    const record = await ctx.readRecord();

    expect({ sent, record }).toStrictEqual({ sent: { kind, fileID: 'file-1' }, record: [] });
  },
);

test('it gives nothing again for a key it was sent before', async () => {
  const ctx = await setupTest();

  const delivery = {
    key: 'look',
    value: { text: 'look', fileIDs: ['file-1'] },
    wake: true,
  };

  await ctx.sendText(delivery);

  ctx.answer.refusal = { kind: 'no-file', fileID: 'file-1' };

  const repeat = await ctx.sendText(delivery);

  expect({ repeat, given: ctx.given.length }).toStrictEqual({
    repeat: {
      kind: 'accepted',
      messageID: expect.any(String),
      wakes: true,
      isRepeat: true,
    },
    given: 1,
  });
});

test('it asks to give nothing for a type that marks no file', async () => {
  const ctx = await setupTest();
  const sent = await ctx.sendNote();

  expect({ sent: sent.kind, given: ctx.given }).toStrictEqual({ sent: 'accepted', given: [] });
});

test('it asks to give the files of a type whose mark sits in a definition', async () => {
  const kernelPorts = createKernelPorts();
  const given: unknown[] = [];

  const album = z.object({
    cover: field.file(),
    get inside() {
      return z.array(album);
    },
  });

  const shelved = threads.messages.type({ value: z.object({ album }) });

  const kit = defineFeature<object>()({
    name: 'shelf',
    subjects: {},
    migrations: [],
    uses: { threads: threads.messages.use({ album: shelved }) },
  });

  const desk = buildDesk({ model: buildScript({}) });

  const testHost = await startTestHost({
    ports: kernelPorts,
    features: [desk.feature, kit.feature({ operations: {} })],
    services: [
      threads.create({
        capability: kernelPorts.capability,
        worker: 'assistant',
        isUserMessage: (id) => id === 'user',
        operationsFor: () => [],
        isKindNamed: () => true,
        wakeLimit: { times: 4 },
        giveFiles: (_wired, request) => {
          given.push(request.value);

          return Promise.resolve(null);
        },
      }),
    ],
  });

  await testHost.write(desk.feature, (tx) => desk.work.open(tx.wired, { id: 'home', cause: [] }));

  const value = { album: { cover: 'file-1', inside: [{ cover: 'file-2', inside: [] }] } };

  await testHost.host.writePorts((wired) =>
    kit.uses.threads.deliver(wired, 'home', 'album', {
      key: 'album-1',
      value,

      wake: true,
    }),
  );

  expect(given).toStrictEqual([value]);
});

test('it refuses a text that names a file when the distribution passes no giveFiles', async () => {
  const ctx = await setupTest();

  await ctx.restartWithoutFiles();

  const sent = await ctx.sendText({
    key: 'look',
    value: { text: 'look', fileIDs: ['file-1', 'file-2'] },
    wake: true,
  });

  const record = await ctx.readRecord();

  expect({ sent, record }).toStrictEqual({
    sent: { kind: 'no-file', fileID: 'file-1' },
    record: [],
  });
});

test.each([{ text: 'look' }, { text: 'look', fileIDs: [] }])(
  'it delivers a text that names no file, as %j, when the distribution passes no giveFiles',
  async (value) => {
    const ctx = await setupTest();

    await ctx.restartWithoutFiles();

    const sent = await ctx.sendText({ key: 'look', value, wake: true });
    const record = await ctx.readRecord();

    expect({ sent: sent.kind, record }).toStrictEqual({ sent: 'accepted', record: [value] });
  },
);

test('it keeps the original no-wake receipt after erasure, and tells nobody', async () => {
  const ctx = await setupTest(1);

  await ctx.sendHome({
    key: 'opening',
    value: { text: 'The eastern path is clear.' },
    wake: true,
    wakeChain: { kind: 'peer' },
  });

  await ctx.runStep();

  const delivery = {
    key: 'update',
    value: { text: 'The western path is muddy.' },
    wake: true,
    wakeChain: { kind: 'peer', from: 'home' },
  } as const;

  const before = await ctx.readTranscript();
  const sent = await ctx.sendText(delivery);

  await ctx.runStep();

  const after = await ctx.readTranscript();

  expect(after).toStrictEqual(before);

  expect(sent).toStrictEqual({
    kind: 'accepted',
    messageID: expect.any(String),
    wakes: false,
    wakeLimitReached: true,
  });

  if (sent.kind !== 'accepted') {
    throw new Error('Expected a stored message');
  }

  await ctx.forget(sent.messageID);
  await ctx.restartWithoutFiles();

  const repeat = await ctx.sendText({ ...delivery, wakeChain: { kind: 'reset' } });

  expect(repeat).toStrictEqual({
    ...sent,
    isRepeat: true,
  });
});

test('it reads an inbox reference from its source and loses the value when the source is erased', async () => {
  const kernelPorts = createKernelPorts();
  const taken: Message[] = [];

  const openedInboxes = new Set<string>();

  const desk = buildDesk({
    model: () => Promise.resolve({ text: '' }),
    onTaken: (message) => {
      taken.push(message);
    },
  });

  let source: EventEnvelope | null = null;
  const words = text.value;

  const value = {
    text: 'The trees are blooming.',
    pasted: [{ start: 4, end: 9, source: 'pasted' }],
    zone: 'Europe/Lisbon',
  } satisfies z.infer<typeof words>;

  const user = { id: 'user', label: 'User' };
  const from = { action: { id: 'authored', actor: user, cause: [] } };

  const post = threads.messages.type({
    value: words,
    hasWords: true,
    readValue: (wired, query) => readValue(wired, query),
  });

  const kit = defineFeature<object>()({
    name: 'notes',
    subjects: { post: { shortIDPrefix: 'pst', forget: 'plain' } },
    migrations: [],
    uses: { messages: threads.messages.use({ post }) },
  });

  const readValue: WiredReadPort<[query: ReferencedMessage], z.infer<typeof words> | null> =
    kit.readPort(async (tx, query) => {
      openedInboxes.add(query.inboxID);

      if (source === null || source.subject.id !== query.reference.id) {
        return null;
      }

      const held = await tx.readPayload(source.eventID);

      return held.kind === 'present' ? words.parse(held.payload) : null;
    });

  const notes = kit.feature({
    operations: {},
    projections: [
      kit.projection({
        name: 'posts',
        version: 1,
        kinds: ['notes.posted'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      }),
    ],
  });

  const service = threads.create({
    capability: kernelPorts.capability,
    worker: 'scribe',
    isUserMessage: (id) => id === 'user',
    operationsFor: () => [],
    isKindNamed: () => true,
    wakeLimit: { times: 3 },
    giveFiles: () => Promise.resolve(null),
  });

  const host = await startTestHost({
    ports: kernelPorts,
    features: [desk.feature, notes],
    services: [service],
    actors: [
      { id: 'scribe', label: 'Scribe' },
      { id: 'user', label: 'User' },
    ],
  });

  await host.write(desk.feature, async (tx) => {
    await desk.work.open(tx.wired, { id: 'garden', cause: [] });
    await desk.work.open(tx.wired, { id: 'orchard', cause: [] });
  });

  const reference = await host.write(notes, async (tx) => {
    const subject = tx.newSubject('notes.post');

    source = await tx.append({
      kind: 'notes.posted',
      subject,
      payload: value,
    });

    await kit.uses.messages.deliver(tx.wired, 'garden', 'post', {
      key: 'spring',
      value,
      from,
      reference: subject,
      wake: true,
    });

    await kit.uses.messages.deliver(tx.wired, 'orchard', 'post', {
      key: 'spring',
      value,
      from,
      reference: subject,
      wake: false,
    });

    return subject;
  });

  const action = { cause: [{ type: 'threads.thread', id: 'garden' }] };

  const before = await host.read(notes, async (tx) => ({
    zone: await service.readZone(tx.wired),
    typed: await service.wasTyped(tx.wired, action, 'blooming'),
    pasted: await service.wasTyped(tx.wired, action, 'trees'),
  }));

  await host.runWorker('threads.desk-1');

  await host.write(notes, async (tx) => {
    await tx.forget(reference);

    await kit.uses.messages.deliver(tx.wired, 'orchard', 'text', {
      key: 'next',
      value: { text: 'Check the fruit next week.' },
      wake: true,
    });
  });

  await host.runWorker('threads.desk-1');

  const after = await host.read(notes, async (tx) => ({
    zone: await service.readZone(tx.wired),
    typed: await service.wasTyped(tx.wired, action, 'blooming'),
    pasted: await service.wasTyped(tx.wired, action, 'trees'),
  }));

  expect({ before, after }).toStrictEqual({
    before: { zone: 'Europe/Lisbon', typed: true, pasted: false },
    after: { zone: 'UTC', typed: false, pasted: false },
  });

  expect(taken.filter((message) => post.is(message)).map((message) => message.value)).toStrictEqual(
    [value, null],
  );

  expect(openedInboxes).toStrictEqual(new Set(['garden', 'orchard']));
});
