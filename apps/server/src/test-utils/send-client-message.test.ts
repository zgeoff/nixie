import { expect, test } from 'bun:test';
import { createFakeClock } from '@zgeoff/testing/clock';
import { createTestClient } from './create-test-client';
import { sendClientMessage } from './send-client-message';
import { startInProcessNixie } from './start-in-process-nixie';

async function setupTest() {
  const nixie = await startInProcessNixie();

  return nixie;
}

test('it sends the message with its spans and returns the thread once the reply arrives', async () => {
  const ctx = await setupTest();
  const api = await createTestClient(ctx);

  ctx.guest.addReplies({ text: 'Hello back.' });

  const records = await sendClientMessage(
    api.client,
    { text: 'Hello.', spans: [{ start: 0, end: 6, source: 'typed' }] },
    'Hello back.',
  );

  expect(records.filter((record) => record.message !== undefined)).toMatchObject([
    {
      kind: 'owner_message',
      message: { text: 'Hello.', spans: [{ start: 0, end: 6, source: 'typed' }] },
    },
    { kind: 'model.reply', message: { text: 'Hello back.' } },
  ]);
});

test('it sends a message with no spans, which the server labels typed', async () => {
  const ctx = await setupTest();
  const api = await createTestClient(ctx);

  ctx.guest.addReplies({ text: 'Hello back.' });

  const records = await sendClientMessage(api.client, { text: 'Hello.' }, 'Hello back.');

  expect(records.find((record) => record.kind === 'owner_message')?.message?.spans).toStrictEqual([
    { start: 0, end: 6, source: 'typed' },
  ]);
});

test('it waits for the model reply when the reply repeats the message', async () => {
  const ctx = await setupTest();
  const api = await createTestClient(ctx);

  ctx.guest.addReplies({ text: 'Echo.' });

  const records = await sendClientMessage(api.client, { text: 'Echo.' }, 'Echo.');

  expect(records.filter((record) => record.message?.text === 'Echo.')).toMatchObject([
    { kind: 'owner_message' },
    { kind: 'model.reply' },
  ]);
});

test('it rejects once the clock it is given reaches the timeout before the reply', async () => {
  const ctx = await setupTest();
  const api = await createTestClient(ctx);

  const clock = createFakeClock({ startMs: 0 });

  ctx.guest.addReplies({ text: 'Hello back.' });

  await expect(
    sendClientMessage(api.client, { text: 'Hello.' }, 'Another reply.', {
      timeoutMs: 0,
      now: clock.now,
    }),
  ).rejects.toThrowWithMessage(Error, 'condition not met within 0 ms');
});

test('it waits for a new reply when an earlier turn gave the same one', async () => {
  const ctx = await setupTest();
  const api = await createTestClient(ctx);

  ctx.guest.addReplies({ text: 'Noted.' }, { text: 'Noted.' });

  await sendClientMessage(api.client, { text: 'First.' }, 'Noted.');

  const records = await sendClientMessage(api.client, { text: 'Second.' }, 'Noted.');

  expect(records.filter((record) => record.message !== undefined)).toMatchObject([
    { kind: 'owner_message', message: { text: 'First.' } },
    { kind: 'model.reply', message: { text: 'Noted.' } },
    { kind: 'owner_message', message: { text: 'Second.' } },
    { kind: 'model.reply', message: { text: 'Noted.' } },
  ]);
});
