import { expect, test } from 'bun:test';
import { seedStaleProjections } from '@heynixie/events/test-utils';
import { defineFeature, field } from '@heynixie/kernel';
import type { WiredTx } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { search } from '@heynixie/search';
import { buildFakeEncoderSession, buildFakeKeywordIndex } from '@heynixie/search/test-utils';
import { threads } from '@heynixie/threads';
import { toSettledResult } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { CONVERSATION_THREAD_ID } from '../constants.ts';
import { createTestConversation } from '../test-utils/create-test-conversation.ts';
import { pickDoneValue } from '../test-utils/pick-done-value.ts';
import { schemas } from './schemas.ts';

async function setupTest() {
  const subjects = { note: { shortIDPrefix: 'old', forget: 'plain' } } as const;

  interface ArchiveScope {
    readonly name: 'archive';
    readonly tables: Record<string, never>;
    readonly subjects: 'archive.note';
  }

  const kit = defineFeature<ArchiveScope['tables']>()({
    name: 'archive',
    subjects,
    migrations: [],
    uses: {
      inboxes: threads.runners.use<ArchiveScope>({
        slots: 1,
        runStep: async () => {},
      }),
      messages: threads.messages.use({}),
    },
  });

  const source = kit.feature({
    operations: {},
    inMemory: [
      {
        name: 'archive',
        kinds: ['archive.wrote'],
        apply: () => {},
        forget: () => {},
        clear: () => {},
      },
    ],
  });

  const sourceWords = z.object({ text: z.string(), title: z.string() });

  const readImportedWords = kit.readPort(async (tx, ids: readonly string[]) => {
    const payloads = await tx.readPayloads(ids);

    return new Map(
      [...payloads].map(([id, payload]) => [
        id,
        payload.kind === 'present' ? sourceWords.parse(payload.payload) : null,
      ]),
    );
  });

  const assistant = { id: 'assistant', label: 'Assistant' };

  const built = createTestConversation({
    ownerID: 'owner',
    assistantID: assistant.id,
    ordinary: {
      userID: 'owner',
      originalAgentID: 'first-agent',
      readAgentID: () => Promise.resolve(null),
      readAgentName: (_wired, agentID) => Promise.resolve(`The ${agentID}`),
      resolveAgent: () => Promise.resolve({ agentID: 'usual-default' }),
      readImportedWords,
      stopMembershipTriggers: () => Promise.resolve([]),
      readMembershipTriggers: () => Promise.resolve([]),
      scrubText: (text) => text,
      giveWithoutRecipients: () => Promise.resolve(null),
    },
  });

  const searching = search.create({
    openKeywordIndex: buildFakeKeywordIndex,
    encoder: { id: 'test', open: () => Promise.resolve(buildFakeEncoderSession({ meanings: {} })) },
    report: () => {},
  });

  const [conversation] = built.features;
  const [, service] = built.services;
  const ordinary = built.ordinary;

  invariant(ordinary !== undefined);

  const features = [conversation, source] as const;
  const services = [...built.services, searching] as const;

  const host = await startTestHost({
    features,
    services,
    actors: [{ id: 'owner', label: 'Owner' }, assistant],
  });

  await host.write(conversation, (tx) => built.open(tx.wired));

  const original = await host.write(source, async (tx) => {
    const subject = tx.newSubject('archive.note');

    await kit.uses.inboxes.open(tx.wired, {
      id: 'old-inbox',
      cause: [subject],
      startedBy: CONVERSATION_THREAD_ID,
    });

    const title = await tx.append({
      kind: 'archive.wrote',
      subject,
      payload: { title: 'Blue kiln', text: 'Shape the handle.' },
    });

    const previous = await kit.uses.messages.deliver(tx.wired, 'old-inbox', 'text', {
      key: 'kept/example',
      value: {
        text: 'Try the terracotta',
        fileIDs: [field.file().parse('file-old')],
        pasted: [{ start: 8, end: 18, source: 'pasted' }],
        zone: 'Europe/Lisbon',
      },
      from: { thread: CONVERSATION_THREAD_ID },
      wake: true,
    });

    invariant(previous.kind === 'accepted');

    return { subject, title, previous };
  });

  const writeHistory = (wired: WiredTx, originalInboxID: string | null) =>
    ordinary.importHistory(
      wired,
      {
        originalInboxID,
        sourceKey: originalInboxID ?? 'archive-record',
        titleEventID: original.title.eventID,
        agentID: 'first-agent',
        model: 'compact',
        entries: [
          {
            eventID: original.title.eventID,
            atMs: original.title.atMs,
            seq: original.title.seq,
            author: { kind: 'user' },
            field: 'text',
            originInboxID: null,
          },
        ],
      },
      async (importing, opening) => {
        const [membership] = opening.cause;

        invariant(membership !== undefined);

        await service.importInbox(importing, {
          inboxID: opening.id,
          sourceFeature: 'archive',
          membership,
        });
      },
    );

  return {
    conversation,
    features,
    host,
    ordinary,
    original,
    service,
    services,
    source,
    writeHistory,
    forgetOriginal: () =>
      host.write(source, (tx) =>
        kit.uses.inboxes.forgetMessage(tx.wired, 'old-inbox', original.previous.messageID),
      ),
  };
}

test('it keeps the old inbox, original message and file links without carrying an old wake into the new runner', async () => {
  const ctx = await setupTest();

  const imported = await ctx.host.write(ctx.conversation, (tx) =>
    ctx.writeHistory(tx.wired, 'old-inbox'),
  );

  const read = await ctx.host.capability().act('conversation.read-thread', {
    threadID: schemas.threadIDInput.parse(imported.threadID),
  });

  const runner = await ctx.host.read(ctx.service.owner, (tx) =>
    tx.db
      .selectFrom('threads_threads')
      .select(['feature', 'started_by', 'cause'])
      .where('thread_id', '=', imported.inboxID)
      .executeTakeFirstOrThrow(),
  );

  const [delivery] = await ctx.host.read(ctx.service.owner, (tx) =>
    ctx.service.readRecord(tx.wired, imported.inboxID, {
      messageID: ctx.original.previous.messageID,
      limit: 1,
    }),
  );

  expect(imported).toMatchObject({
    threadID: 'old-inbox',
    inboxID: 'old-inbox',
    agentID: 'first-agent',
  });

  expect(runner).toStrictEqual({
    feature: 'conversation',
    started_by: null,
    cause: JSON.stringify([{ type: 'conversation.membership', id: imported.membershipID }]),
  });

  expect(delivery?.wakesAtMs).toBeNull();

  expect(pickDoneValue(read)).toMatchObject({
    thread: { subject: 'Blue kiln' },
    messages: [
      { messageID: ctx.original.title.eventID, text: 'Shape the handle.' },
      {
        messageID: ctx.original.previous.messageID,
        author: { kind: 'agent', agentID: 'first-agent' },
        originThreadID: CONVERSATION_THREAD_ID,
        fileIDs: ['file-old'],
        pasted: [{ start: 8, end: 18, source: 'pasted' }],
        zone: 'Europe/Lisbon',
      },
    ],
  });
});

test('it rolls back a new history thread, reuses its committed identity across rebuilds and reads no forgotten source words', async () => {
  const ctx = await setupTest();

  const interrupted = await toSettledResult(
    ctx.host.write(ctx.conversation, async (tx) => {
      const created = await ctx.writeHistory(tx.wired, null);

      throw new Error(created.threadID);
    }),
  );

  invariant(interrupted.status === 'rejected' && interrupted.reason instanceof Error);

  const imported = await ctx.host.write(ctx.conversation, (tx) => ctx.writeHistory(tx.wired, null));

  await ctx.host.writeRestored({ copyID: 'archived-store', takenAtMs: 0 });
  await ctx.host.write(ctx.source, (tx) => tx.forget(ctx.original.subject));

  await seedStaleProjections(ctx.host.store);

  const rebuilt = await ctx.host.restart(ctx.features, ctx.services);

  await seedStaleProjections(rebuilt.store);

  const replayed = await rebuilt.restart(ctx.features, ctx.services);
  const repeated = await replayed.write(ctx.conversation, (tx) => ctx.writeHistory(tx.wired, null));

  const read = await replayed.capability().act('conversation.read-thread', {
    threadID: schemas.threadIDInput.parse(imported.threadID),
  });

  const cause = await replayed.read(ctx.conversation, (tx) =>
    tx.readCauseState([{ type: 'threads.thread', id: imported.inboxID }]),
  );

  expect(imported.threadID).not.toBe(interrupted.reason.message);
  expect(repeated).toStrictEqual(imported);
  expect(cause.held?.scope).toBe('all');

  expect(pickDoneValue(read)).toMatchObject({
    thread: { subject: 'Thread' },
    messages: [{ messageID: ctx.original.title.eventID, text: null }],
  });
});

test('it forgets a message that only the inbox of a kept thread holds', async () => {
  const ctx = await setupTest();

  const imported = await ctx.host.write(ctx.conversation, (tx) =>
    ctx.writeHistory(tx.wired, 'old-inbox'),
  );

  const messageID = ctx.original.previous.messageID;

  const forgotten = await ctx.host.capability().act('conversation.forget', { messageID });
  const again = await ctx.host.capability().act('conversation.forget', { messageID });

  const read = await ctx.host.capability().act('conversation.read-thread', {
    threadID: schemas.threadIDInput.parse(imported.threadID),
  });

  expect({
    forgotten: pickDoneValue(forgotten).kind,
    again,
    message: pickDoneValue(read).messages.find((message) => message.messageID === messageID)?.text,
  }).toStrictEqual({
    forgotten: 'forgotten',
    again: expect.objectContaining({
      kind: 'refused',
      refusal: { kind: 'already-forgotten' },
    }),
    message: null,
  });
});

test('it reads the words of an imported message for the card that asks to forget it', async () => {
  const ctx = await setupTest();

  await ctx.host.write(ctx.conversation, (tx) => ctx.writeHistory(tx.wired, 'old-inbox'));

  const target = await ctx.host.read(ctx.conversation, (tx) =>
    ctx.ordinary.readForgetTarget(tx.wired, ctx.original.title.eventID),
  );

  expect(target).toStrictEqual({
    threadID: expect.any(String),
    messageID: ctx.original.title.eventID,
    erased: false,
    text: 'Shape the handle.',
  });
});

test('it finds a keyed legacy delivery after the recipient forgot the message', async () => {
  const ctx = await setupTest();

  await ctx.forgetOriginal();

  const receipts = await ctx.host.read(ctx.service.owner, (tx) =>
    ctx.service.readUpgradeDeliveries(tx.wired, {
      sender: 'archive',
      inboxIDs: ['old-inbox'],
      keys: ['kept/example', 'kept/absent'],
    }),
  );

  expect(receipts).toStrictEqual(new Set(['kept/example']));
});
