import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Conversation } from '@heynixie/conversation';
import { conversation } from '@heynixie/conversation';
import type { Projection } from '@heynixie/core';
import { manualClock } from '@heynixie/core/test-utils';
import { openLocalKeyRing } from '@heynixie/events';
import { installConversation, startConversation } from './start-conversation.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'conversation-'));

  onTestFinished(() => rmSync(folder, { recursive: true, force: true }));

  const dataPath = join(folder, 'data.db');
  const keyRing = openLocalKeyRing(new Uint8Array(32).fill(7));
  const clock = manualClock(1_800_000_000_000);
  const owner = installConversation({ dataPath, keyRing, clock });

  return {
    folder,
    owner,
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

  expect(forgotten).toStrictEqual({ kind: 'done', value: { kind: 'forgotten' } });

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
