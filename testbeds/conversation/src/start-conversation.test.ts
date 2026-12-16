import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Conversation } from '@heynixie/conversation';
import { conversation } from '@heynixie/conversation';
import type { Projection } from '@heynixie/core';
import { manualClock } from '@heynixie/core/test-utils';
import { openLocalKeyRing } from '@heynixie/events';
import { damagePayload } from './damage-payload.ts';
import { installConversation, startConversation } from './start-conversation.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'conversation-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const dataPath = join(folder, 'data.db');
  const keyRing = openLocalKeyRing(new Uint8Array(32).fill(7));
  const clock = manualClock(1_800_000_000_000);
  const owner = installConversation({ dataPath, keyRing, clock });

  return {
    folder,
    owner,
    clock,
    damagePayload: (eventID: string) => {
      damagePayload(dataPath, eventID);
    },
    startHost: async (inbox: Conversation) => {
      const host = await startConversation({ dataPath, keyRing, clock, owner, inbox });

      onTestFinished(() => host.running.stop());

      return host;
    },
  };
}

test('it returns a posted message from read, authored by the actor who posted it', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost(conversation());

  await host.client.call('conversation.post', { text: 'Morning' });

  const result = await host.client.call('conversation.read', {});

  expect(result).toStrictEqual({
    kind: 'done',
    value: [
      {
        messageID: expect.any(String),
        atMs: 1_800_000_000_000,
        author: { kind: 'actor', actorID: ctx.owner.actorID },
        state: 'present',
        text: 'Morning',
      },
    ],
  });
});

test.each(['', '   '])('it refuses to post the blank text %p', async (text) => {
  const ctx = setupTest();

  const host = await ctx.startHost(conversation());
  const result = await host.client.call('conversation.post', { text });

  expect(result).toStrictEqual({
    kind: 'invalid',
    issue: 'set text to the words of the message',
  });
});

test('it posts a received item once when its sender repeats the key, and returns the first receipt', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost(conversation());

  const soil = {
    key: 'probe/7',
    text: 'Soil is dry in bed 3',
    noteID: crypto.randomUUID(),
    failAfter: false,
  };

  const first = await host.client.call('garden.send', soil);
  const repeat = await host.client.call('garden.send', soil);

  expect(repeat).toStrictEqual(first);

  const result = await host.client.call('conversation.read', {});

  expect(result).toStrictEqual({
    kind: 'done',
    value: [
      {
        messageID: expect.any(String),
        atMs: 1_800_000_000_000,
        author: { kind: 'sender', sender: 'garden-bot' },
        state: 'present',
        text: 'Soil is dry in bed 3',
      },
    ],
  });
});

test('it gives each sender its own message when two senders use the same key', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost(conversation());

  await host.client.call('garden.send', {
    key: 'probe/7',
    text: 'Soil is dry in bed 3',
    noteID: crypto.randomUUID(),
    failAfter: false,
  });

  await host.client.call('doorbell.ring', { key: 'probe/7' });

  const result = await host.client.call('conversation.read', {});

  expect(result).toStrictEqual({
    kind: 'done',
    value: [
      expect.objectContaining({
        author: { kind: 'sender', sender: 'garden-bot' },
        text: 'Soil is dry in bed 3',
      }),
      expect.objectContaining({
        author: { kind: 'sender', sender: 'front-door' },
        text: 'Parcel at the door',
      }),
    ],
  });
});

test('it leaves no message and no event when the sender throws after delivery in the same transaction', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost(conversation());

  const sent = await host.client.call('garden.send', {
    key: 'probe/8',
    text: 'Shed door open',
    noteID: crypto.randomUUID(),
    failAfter: true,
  });

  expect(sent).toMatchObject({ kind: 'failed' });

  const result = await host.client.call('conversation.read', {});

  expect(result).toStrictEqual({ kind: 'done', value: [] });

  expect(
    host.running.history({}).filter((event) => event.kind.startsWith('conversation.')),
  ).toStrictEqual([]);
});

test('it accepts the retry of a delivery that rolled back', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost(conversation());

  const item = { key: 'probe/8', text: 'Shed door open', noteID: crypto.randomUUID() };

  await host.client.call('garden.send', { ...item, failAfter: true });

  const retried = await host.client.call('garden.send', { ...item, failAfter: false });

  expect(retried).toStrictEqual({
    kind: 'done',
    value: { kind: 'accepted', receipt: expect.any(String) },
  });
});

test('it keeps a forgotten message in place with no text, and erases its event', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost(conversation());
  const posted = await host.client.call('conversation.post', { text: 'My door code is 4417' });

  const messageID = posted.kind === 'done' ? posted.value.messageID : '';

  const forgotten = await host.client.call('conversation.forget', { messageID });

  expect(forgotten).toStrictEqual({ kind: 'done', value: { kind: 'forgotten', sources: [] } });

  const result = await host.client.call('conversation.read', {});

  expect(result).toStrictEqual({
    kind: 'done',
    value: [
      {
        messageID,
        atMs: 1_800_000_000_000,
        author: { kind: 'actor', actorID: ctx.owner.actorID },
        state: 'forgotten',
      },
    ],
  });

  expect(
    host.running.history({}).find((event) => event.kind === 'conversation.posted')?.payload,
  ).toMatchObject({ kind: 'erased' });
});

test('it leaves no trace of forgotten text in the data files after stop', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost(conversation());

  const posted = await host.client.call('conversation.post', {
    text: 'sentinel-copper-teapot-5821',
  });

  await host.client.call('conversation.forget', {
    messageID: posted.kind === 'done' ? posted.value.messageID : '',
  });

  await host.running.stop();

  const files = readdirSync(ctx.folder).map((name) =>
    readFileSync(join(ctx.folder, name)).toString('latin1'),
  );

  expect(files).toSatisfyAll((bytes: string) => !bytes.includes('sentinel-copper-teapot-5821'));
});

test('it reports an unknown message as not found when asked to forget it', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost(conversation());
  const result = await host.client.call('conversation.forget', { messageID: crypto.randomUUID() });

  expect(result).toStrictEqual({
    kind: 'done',
    value: { kind: 'not-found' },
  });
});

test('it reports a message forgotten twice as already forgotten', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost(conversation());
  const posted = await host.client.call('conversation.post', { text: 'Morning' });

  const messageID = posted.kind === 'done' ? posted.value.messageID : '';

  await host.client.call('conversation.forget', { messageID });

  const result = await host.client.call('conversation.forget', { messageID });

  expect(result).toStrictEqual({
    kind: 'done',
    value: { kind: 'already-forgotten' },
  });
});

test('it returns the first receipt and posts nothing when a sender retries a forgotten delivery', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost(conversation());

  const soil = {
    key: 'probe/7',
    text: 'Soil is dry in bed 3',
    noteID: crypto.randomUUID(),
    failAfter: false,
  };

  const first = await host.client.call('garden.send', soil);

  const receipt =
    first.kind === 'done' && first.value.kind === 'accepted' ? first.value.receipt : '';

  await host.client.call('conversation.forget', { messageID: receipt });

  const retry = await host.client.call('garden.send', soil);

  expect(retry).toStrictEqual({ kind: 'done', value: { kind: 'accepted', receipt } });

  const result = await host.client.call('conversation.read', {});

  expect(result).toStrictEqual({
    kind: 'done',
    value: [expect.objectContaining({ messageID: receipt, state: 'forgotten' })],
  });
});

test('it forgets a message copied from a source when that source is erased, and keeps unrelated messages', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost(conversation());

  const noteID = crypto.randomUUID();

  await host.client.call('garden.send', {
    key: 'probe/7',
    text: 'Soil is dry in bed 3',
    noteID,
    failAfter: false,
  });

  await host.client.call('garden.send', {
    key: 'probe/9',
    text: 'Rain tonight',
    noteID: crypto.randomUUID(),
    failAfter: false,
  });

  await host.client.call('conversation.post', { text: 'Morning' });
  await host.client.call('garden.forget', { noteID });

  const result = await host.client.call('conversation.read', {});

  expect(result).toStrictEqual({
    kind: 'done',
    value: [
      expect.objectContaining({
        author: { kind: 'sender', sender: 'garden-bot' },
        state: 'forgotten',
      }),
      expect.objectContaining({ state: 'present', text: 'Rain tonight' }),
      expect.objectContaining({ state: 'present', text: 'Morning' }),
    ],
  });
});

test('it keeps forgotten placeholders and first receipts after a projection rebuild', async () => {
  const ctx = setupTest();

  const before = await ctx.startHost(conversation());

  const noteID = crypto.randomUUID();
  const soil = { key: 'probe/7', text: 'Soil is dry in bed 3', noteID, failAfter: false };

  const first = await before.client.call('garden.send', soil);

  await before.client.call('conversation.post', { text: 'Morning' });
  await before.client.call('garden.forget', { noteID });
  await before.running.stop();

  const inbox = conversation();

  // A changed projection version makes start reset the projection and replay it from the log.
  const projections: Projection[] = (inbox.projections ?? []).map((projection) => ({
    owner: projection.owner,
    name: projection.name,
    version: 'rebuild-check',
    kinds: projection.kinds,
    reset: projection.reset,
    apply: projection.apply,
    forget: projection.forget,
  }));

  const after = await ctx.startHost({ ...inbox, projections });
  const retry = await after.client.call('garden.send', soil);

  expect(retry).toStrictEqual(first);

  const result = await after.client.call('conversation.read', {});

  expect(result).toStrictEqual({
    kind: 'done',
    value: [
      expect.objectContaining({
        author: { kind: 'sender', sender: 'garden-bot' },
        state: 'forgotten',
      }),
      expect.objectContaining({ state: 'present', text: 'Morning' }),
    ],
  });
});

test('it returns the first receipt for a repeated key after a restart', async () => {
  const ctx = setupTest();

  const before = await ctx.startHost(conversation());

  const soil = {
    key: 'probe/7',
    text: 'Soil is dry in bed 3',
    noteID: crypto.randomUUID(),
    failAfter: false,
  };

  const first = await before.client.call('garden.send', soil);

  await before.running.stop();

  const after = await ctx.startHost(conversation());
  const retry = await after.client.call('garden.send', soil);

  expect(retry).toStrictEqual(first);
});

test.each([
  { key: 'probe/1', text: '  ' },
  { key: '', text: 'Rain tonight' },
])('it fails the sender call and posts nothing for key $key and text $text', async (item) => {
  const ctx = setupTest();

  const host = await ctx.startHost(conversation());

  const sent = await host.client.call('garden.send', {
    ...item,
    noteID: crypto.randomUUID(),
    failAfter: false,
  });

  const read = await host.client.call('conversation.read', {});

  expect({ sent, read }).toStrictEqual({
    sent: { kind: 'failed', reason: expect.any(String) },
    read: { kind: 'done', value: [] },
  });
});

test('it posts both items when one sender uses two keys that differ only in a lone surrogate', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost(conversation());

  await host.client.call('garden.send', {
    key: '\uD800',
    text: 'Frost on the cold frame',
    noteID: crypto.randomUUID(),
    failAfter: false,
  });

  await host.client.call('garden.send', {
    key: '\uD801',
    text: 'Hose left running',
    noteID: crypto.randomUUID(),
    failAfter: false,
  });

  const read = await host.client.call('conversation.read', {});

  expect(read).toStrictEqual({
    kind: 'done',
    value: [
      expect.objectContaining({ text: 'Frost on the cold frame' }),
      expect.objectContaining({ text: 'Hose left running' }),
    ],
  });
});

test('it erases only the copy when a delivered message is forgotten, and names the source it copied', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost(conversation());

  const noteID = crypto.randomUUID();

  const sent = await host.client.call('garden.send', {
    key: 'probe/7',
    text: 'Soil is dry in bed 3',
    noteID,
    failAfter: false,
  });

  const receipt = sent.kind === 'done' && sent.value.kind === 'accepted' ? sent.value.receipt : '';

  const forgotten = await host.client.call('conversation.forget', { messageID: receipt });

  const events = host.running
    .history({})
    .map((event) => ({ kind: event.kind, payload: event.payload.kind }));

  expect({ forgotten, events }).toStrictEqual({
    forgotten: {
      kind: 'done',
      value: {
        kind: 'forgotten',
        sources: [{ sender: 'garden-bot', type: 'garden.note', id: noteID }],
      },
    },
    events: expect.arrayContaining([
      { kind: 'garden.noted', payload: 'present' },
      { kind: 'conversation.received', payload: 'erased' },
    ]),
  });
});

test('it still names the source of a forgotten copy after a projection rebuild', async () => {
  const ctx = setupTest();

  const before = await ctx.startHost(conversation());

  const noteID = crypto.randomUUID();

  const sent = await before.client.call('garden.send', {
    key: 'probe/7',
    text: 'Soil is dry in bed 3',
    noteID,
    failAfter: false,
  });

  const receipt = sent.kind === 'done' && sent.value.kind === 'accepted' ? sent.value.receipt : '';

  await before.running.stop();

  const inbox = conversation();

  const projections: Projection[] = (inbox.projections ?? []).map((projection) => ({
    owner: projection.owner,
    name: projection.name,
    version: 'rebuild-check',
    kinds: projection.kinds,
    reset: projection.reset,
    apply: projection.apply,
    forget: projection.forget,
  }));

  const after = await ctx.startHost({ ...inbox, projections });
  const forgotten = await after.client.call('conversation.forget', { messageID: receipt });

  expect(forgotten).toStrictEqual({
    kind: 'done',
    value: {
      kind: 'forgotten',
      sources: [{ sender: 'garden-bot', type: 'garden.note', id: noteID }],
    },
  });
});

test('it keeps live message text out of every data file while read still returns it', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost(conversation());

  await host.client.call('conversation.post', { text: 'sentinel-quartz-lantern-7710' });

  await host.client.call('garden.send', {
    key: 'probe/7',
    text: 'sentinel-maple-kettle-3048',
    noteID: crypto.randomUUID(),
    failAfter: false,
  });

  const read = await host.client.call('conversation.read', {});

  const files = readdirSync(ctx.folder);

  const holdingText = files.filter((name) =>
    /sentinel-(?:quartz-lantern-7710|maple-kettle-3048)/u.test(
      readFileSync(join(ctx.folder, name)).toString('latin1'),
    ),
  );

  expect({ read, holdingText }).toStrictEqual({
    read: {
      kind: 'done',
      value: [
        expect.objectContaining({ state: 'present', text: 'sentinel-quartz-lantern-7710' }),
        expect.objectContaining({ state: 'present', text: 'sentinel-maple-kettle-3048' }),
      ],
    },
    holdingText: [],
  });

  expect(files).toIncludeAllMembers(['data.db', 'data.db-wal']);
});

test('it reports a message whose sealed text is damaged, and keeps the messages around it', async () => {
  const ctx = setupTest();

  const before = await ctx.startHost(conversation());

  await before.client.call('conversation.post', { text: 'Morning' });
  await before.client.call('conversation.post', { text: 'Lunch at one' });

  const posted = before.running.history({}).find((event) => event.kind === 'conversation.posted');

  await before.running.stop();

  ctx.damagePayload(posted?.eventID ?? 'missing');

  const after = await ctx.startHost(conversation());
  const read = await after.client.call('conversation.read', {});

  expect(read).toStrictEqual({
    kind: 'done',
    value: [
      expect.objectContaining({ state: 'damaged', detail: expect.any(String) }),
      expect.objectContaining({ state: 'present', text: 'Lunch at one' }),
    ],
  });
});

test('it returns messages a page at a time, in order', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost(conversation());

  await host.client.call('conversation.post', { text: 'One' });
  await host.client.call('conversation.post', { text: 'Two' });
  await host.client.call('conversation.post', { text: 'Three' });

  const first = await host.client.call('conversation.read', { limit: 2 });

  const lastID = first.kind === 'done' ? (first.value.at(-1)?.messageID ?? '') : '';

  const next = await host.client.call('conversation.read', { afterMessageID: lastID, limit: 2 });

  expect({ first, next }).toStrictEqual({
    first: {
      kind: 'done',
      value: [expect.objectContaining({ text: 'One' }), expect.objectContaining({ text: 'Two' })],
    },
    next: { kind: 'done', value: [expect.objectContaining({ text: 'Three' })] },
  });
});

test.each([0, 501, 1.5])('it refuses a page limit of %p', async (limit) => {
  const ctx = setupTest();

  const host = await ctx.startHost(conversation());
  const read = await host.client.call('conversation.read', { limit });

  expect(read).toStrictEqual({
    kind: 'invalid',
    issue: 'set limit to a whole number from 1 to 500',
  });
});

test('it stores a delivery key digest that nobody can compute from the key alone', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost(conversation());

  await host.client.call('garden.send', {
    key: 'probe/7',
    text: 'Soil is dry in bed 3',
    noteID: crypto.randomUUID(),
    failAfter: false,
  });

  const received = host.running.history({}).find((event) => event.kind === 'conversation.received');

  const plainDigests = [
    new Bun.CryptoHasher('sha256').update('probe/7').digest('hex'),
    new Bun.CryptoHasher('sha256').update(Buffer.from('probe/7', 'utf16le')).digest('hex'),
  ];

  expect(plainDigests).not.toContain(received?.open?.['keyDigest']);
  expect(received?.open?.['keyDigest']).toBeString();
});

test('it posts a keyed message once across a restart, and answers the repeat with the first message', async () => {
  const ctx = setupTest();

  const before = await ctx.startHost(conversation());

  const key = crypto.randomUUID();

  const first = await before.client.call('conversation.post', { text: 'Seeds arrive Monday', key });

  await before.running.stop();

  const after = await ctx.startHost(conversation());
  const retry = await after.client.call('conversation.post', { text: 'Seeds arrive Monday', key });
  const read = await after.client.call('conversation.read', {});

  const firstID = first.kind === 'done' ? first.value.messageID : 'none';

  expect({ first, retry, read }).toStrictEqual({
    first: { kind: 'done', value: { messageID: expect.any(String) } },
    retry: { kind: 'done', value: { messageID: firstID, repeat: 'same-text' } },
    read: {
      kind: 'done',
      value: [expect.objectContaining({ messageID: firstID, text: 'Seeds arrive Monday' })],
    },
  });
});

test('it posts nothing for a key reused with other words, and says so', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost(conversation());

  const key = crypto.randomUUID();

  const first = await host.client.call('conversation.post', { text: 'Water the beans', key });
  const reused = await host.client.call('conversation.post', { text: 'Water the peas', key });
  const read = await host.client.call('conversation.read', {});

  const firstID = first.kind === 'done' ? first.value.messageID : 'none';

  expect({ reused, count: read.kind === 'done' ? read.value.length : -1 }).toStrictEqual({
    reused: { kind: 'done', value: { messageID: firstID, repeat: 'other-text' } },
    count: 1,
  });
});

test('it answers the repeat of a forgotten keyed message with the first message, and posts nothing', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost(conversation());

  const key = crypto.randomUUID();

  const first = await host.client.call('conversation.post', { text: 'Gate code 2291', key });

  const firstID = first.kind === 'done' ? first.value.messageID : 'none';

  await host.client.call('conversation.forget', { messageID: firstID });

  const retry = await host.client.call('conversation.post', { text: 'Gate code 2291', key });
  const read = await host.client.call('conversation.read', {});

  expect({ retry, read }).toStrictEqual({
    retry: { kind: 'done', value: { messageID: firstID, repeat: 'same-text' } },
    read: {
      kind: 'done',
      value: [expect.objectContaining({ messageID: firstID, state: 'forgotten' })],
    },
  });
});

test('it reads the newest page, then the page before it, each oldest first', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost(conversation());

  for (const text of ['One', 'Two', 'Three', 'Four', 'Five']) {
    await host.client.call('conversation.post', { text });
  }

  const newest = await host.client.call('conversation.read', { newest: true, limit: 2 });

  const firstID = newest.kind === 'done' ? (newest.value[0]?.messageID ?? '') : '';

  const earlier = await host.client.call('conversation.read', {
    beforeMessageID: firstID,
    limit: 2,
  });

  const toTexts = (result: typeof newest) =>
    result.kind === 'done'
      ? result.value.map((message) => (message.state === 'present' ? message.text : null))
      : [];

  expect({ newest: toTexts(newest), earlier: toTexts(earlier) }).toStrictEqual({
    newest: ['Four', 'Five'],
    earlier: ['Two', 'Three'],
  });
});

test('it refuses a read that names two cursors', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost(conversation());
  const read = await host.client.call('conversation.read', { newest: true, beforeMessageID: 'x' });

  expect(read).toStrictEqual({
    kind: 'invalid',
    issue: 'send at most one of afterMessageID, beforeMessageID, newest and messageID',
  });
});

test('it reads one message by ID, and nothing for an ID no message has', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost(conversation());
  const posted = await host.client.call('conversation.post', { text: 'Bins out tonight' });

  const postedID = posted.kind === 'done' ? posted.value.messageID : 'none';

  const found = await host.client.call('conversation.read', { messageID: postedID });
  const missing = await host.client.call('conversation.read', { messageID: 'no-such-message' });

  expect({ found, missing }).toStrictEqual({
    found: {
      kind: 'done',
      value: [expect.objectContaining({ messageID: postedID, text: 'Bins out tonight' })],
    },
    missing: { kind: 'done', value: [] },
  });
});

test('it reads only the forgotten messages, in order, across a restart', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost(conversation());

  const ids: string[] = [];

  for (const text of ['Keep', 'Drop one', 'Keep too', 'Drop two']) {
    const posted = await host.client.call('conversation.post', { text });

    const postedID = posted.kind === 'done' ? posted.value.messageID : 'none';

    ids.push(postedID);
  }

  const dropOneID = ids[1] ?? '';
  const dropTwoID = ids[3] ?? '';

  await host.client.call('conversation.forget', { messageID: dropTwoID });
  await host.client.call('conversation.forget', { messageID: dropOneID });
  await host.running.stop();

  const again = await ctx.startHost(conversation());
  const forgotten = await again.client.call('conversation.read', { forgotten: true });

  const later = await again.client.call('conversation.read', {
    forgotten: true,
    afterMessageID: dropOneID,
  });

  const toIDs = (result: typeof forgotten) =>
    result.kind === 'done' ? result.value.map((message) => [message.messageID, message.state]) : [];

  expect({ forgotten: toIDs(forgotten), later: toIDs(later) }).toStrictEqual({
    forgotten: [
      [dropOneID, 'forgotten'],
      [dropTwoID, 'forgotten'],
    ],
    later: [[dropTwoID, 'forgotten']],
  });
});

test("it reads null for the time of an actor's newest message when the actor posted none", async () => {
  const ctx = setupTest();

  const host = await ctx.startHost(conversation());
  const heard = await host.client.call('porch.last-heard', { actorID: ctx.owner.actorID });

  expect(heard).toStrictEqual({ kind: 'done', value: null });
});

test("it reads the time of an actor's newest message, and leaves out a sender's message after it", async () => {
  const ctx = setupTest();

  const host = await ctx.startHost(conversation());

  await host.client.call('conversation.post', { text: 'Morning' });

  ctx.clock.advance(60_000);

  await host.client.call('conversation.post', { text: 'Off to work' });

  ctx.clock.advance(60_000);

  await host.client.call('garden.send', {
    key: 'probe/7',
    text: 'Soil is dry in bed 3',
    noteID: crypto.randomUUID(),
    failAfter: false,
  });

  const heard = await host.client.call('porch.last-heard', { actorID: ctx.owner.actorID });

  expect(heard).toStrictEqual({ kind: 'done', value: 1_800_000_060_000 });
});

test("it still reads the time of an actor's newest message once that message is forgotten", async () => {
  const ctx = setupTest();

  const host = await ctx.startHost(conversation());
  const posted = await host.client.call('conversation.post', { text: 'My door code is 4417' });

  const messageID = posted.kind === 'done' ? posted.value.messageID : '';

  await host.client.call('conversation.forget', { messageID });

  const heard = await host.client.call('porch.last-heard', { actorID: ctx.owner.actorID });

  expect(heard).toStrictEqual({ kind: 'done', value: 1_800_000_000_000 });
});

test('it delivers a file reference with its caption, and returns both from read', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost(conversation());

  await host.client.call('garden.send', {
    key: 'chart/1',
    text: 'The rain chart for March',
    noteID: crypto.randomUUID(),
    failAfter: false,
    file: { file: 'file-1', name: 'rain.png', bytes: 2048, mediaType: 'image/png' },
  });

  const result = await host.client.call('conversation.read', {});

  expect(result).toStrictEqual({
    kind: 'done',
    value: [
      {
        messageID: expect.any(String),
        atMs: 1_800_000_000_000,
        author: { kind: 'sender', sender: 'garden-bot' },
        state: 'present',
        text: 'The rain chart for March',
        file: { file: 'file-1', name: 'rain.png', bytes: 2048, mediaType: 'image/png' },
      },
    ],
  });
});

test('it delivers a file reference with a blank caption', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost(conversation());

  await host.client.call('garden.send', {
    key: 'chart/2',
    text: '',
    noteID: crypto.randomUUID(),
    failAfter: false,
    file: { file: 'file-2', name: 'beds.csv', bytes: 12, mediaType: 'text/csv' },
  });

  const result = await host.client.call('conversation.read', {});

  expect(result).toMatchObject({
    kind: 'done',
    value: [{ state: 'present', text: '', file: { file: 'file-2', name: 'beds.csv' } }],
  });
});

test('it refuses a delivery with neither text nor a file', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost(conversation());

  const result = await host.client.call('garden.send', {
    key: 'blank/1',
    text: ' ',
    noteID: crypto.randomUUID(),
    failAfter: false,
  });

  expect(result).toMatchObject({ kind: 'failed' });
});

test('it forgets a delivered file reference when its source is erased', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost(conversation());

  const noteID = crypto.randomUUID();

  await host.client.call('garden.send', {
    key: 'chart/3',
    text: 'The frost chart',
    noteID,
    failAfter: false,
    file: { file: 'file-3', name: 'frost.png', bytes: 99, mediaType: 'image/png' },
  });

  await host.client.call('garden.forget', { noteID });

  const result = await host.client.call('conversation.read', {});

  expect(result).toStrictEqual({
    kind: 'done',
    value: [
      {
        messageID: expect.any(String),
        atMs: 1_800_000_000_000,
        author: { kind: 'sender', sender: 'garden-bot' },
        state: 'forgotten',
      },
    ],
  });
});

test('it keeps the name of a delivered file out of every data file', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost(conversation());

  await host.client.call('garden.send', {
    key: 'chart/4',
    text: 'Seed tally',
    noteID: crypto.randomUUID(),
    failAfter: false,
    file: { file: 'file-4', name: 'tally-zq81vx.csv', bytes: 5, mediaType: 'text/csv' },
  });

  await host.running.stop();

  const stored = readdirSync(ctx.folder)
    .map((name) => readFileSync(join(ctx.folder, name)).toString('latin1'))
    .join('');

  expect(stored).not.toContain('tally-zq81vx');
});
