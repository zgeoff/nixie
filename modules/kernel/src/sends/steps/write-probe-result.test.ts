import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { KERNEL_OWNER } from '../../schema/kernel-owner.ts';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import { buildTestCourier } from '../test-utils/build-test-courier.ts';
import type { CourierRequest, Mailbox } from '../test-utils/build-test-courier.ts';

async function setupTest() {
  const mailbox: Mailbox = {
    deliver: () => Promise.reject(new Error('the test set no answer')),
    look: () => Promise.reject(new Error('the test set no answer')),
    requests: [],
    looks: [],
  };

  const courier = buildTestCourier(mailbox);

  const testHost = await startTestHost({ features: [courier] });

  return {
    ...testHost,
    mailbox,
    courier,
    buildCourier: () => buildTestCourier(mailbox),
    you: testHost.capability(['courier.mail']),

    // Holds the request until the host's stop cuts it, as a kill mid-request would.
    hangUntilCut: (request: CourierRequest) =>
      new Promise<string>((_resolve, reject) => {
        request.signal.addEventListener('abort', () => {
          reject(new Error('cut off'));
        });
      }),
    readSend: () =>
      testHost.store.withReadTransaction((tx) =>
        KERNEL_OWNER.toTables(tx).selectFrom('kernel_sends').selectAll().executeTakeFirstOrThrow(),
      ),
  };
}

test('it looks for a mail a kill cut only once the five minutes the service takes have passed', async () => {
  const ctx = await setupTest();

  ctx.mailbox.deliver = ctx.hangUntilCut;
  ctx.mailbox.look = () => Promise.resolve({ kind: 'landed', sent: 'msg-1' });

  await ctx.you.act('courier.mail', { to: 'fern@example.test' });

  await waitFor(() => {
    expect(ctx.mailbox.requests).toHaveLength(1);
  });

  const restarted = await ctx.restart([ctx.buildCourier()]);

  await restarted.clock.advance(240_000);

  const atFourMinutes = { looks: ctx.mailbox.looks.length, send: await ctx.readSend() };

  await restarted.clock.advance(60_000);

  await waitFor(async () => {
    await restarted.runWorker('kernel.due');

    expect(restarted.notices.map((notice) => notice.result.kind)).toStrictEqual(['done']);
  });

  const received: unknown = {
    atFourMinutes,
    looks: ctx.mailbox.looks,
    requests: ctx.mailbox.requests.length,
    result: restarted.notices[0]?.result,
  };

  expect(received).toStrictEqual({
    atFourMinutes: {
      looks: 0,
      send: expect.objectContaining({ state: 'unknown', next_attempt_at_ms: 300_000 }),
    },
    looks: [ctx.mailbox.requests[0]?.key],
    requests: 1,
    result: expect.objectContaining({ kind: 'done', value: { messageID: 'msg-1' } }),
  });
});

test('it mails again under the same key when the service shows no mail after five minutes', async () => {
  const ctx = await setupTest();

  ctx.mailbox.deliver = ctx.hangUntilCut;
  ctx.mailbox.look = () => Promise.resolve({ kind: 'missing' });

  await ctx.you.act('courier.mail', { to: 'fern@example.test' });

  await waitFor(() => {
    expect(ctx.mailbox.requests).toHaveLength(1);
  });

  ctx.mailbox.deliver = () => Promise.resolve('msg-1');

  const restarted = await ctx.restart([ctx.buildCourier()]);

  await restarted.clock.advance(300_000);

  await waitFor(async () => {
    await restarted.runWorker('kernel.due');

    expect(restarted.notices.map((notice) => notice.result.kind)).toStrictEqual(['done']);
  });

  const [first, second] = ctx.mailbox.requests;

  expect({
    requests: ctx.mailbox.requests.length,
    sameKey: first?.key === second?.key,
    result: restarted.notices[0]?.result,
  }).toStrictEqual({
    requests: 2,
    sameKey: true,
    result: expect.objectContaining({ kind: 'done', value: { messageID: 'msg-1' } }),
  });
});

test('it keeps the note an attempt wrote before a kill cut it', async () => {
  const ctx = await setupTest();

  ctx.mailbox.deliver = ctx.hangUntilCut;

  await ctx.you.act('courier.mail', { to: 'fern@example.test' });

  await waitFor(() => {
    expect(ctx.mailbox.requests).toHaveLength(1);
  });

  const restarted = await ctx.restart([ctx.buildCourier()]);

  const notes = await restarted.read(ctx.courier, (tx) =>
    tx.db.selectFrom('courier_notes').select(['send_key', 'text']).execute(),
  );

  const received: unknown = notes;

  expect(received).toStrictEqual([
    { send_key: ctx.mailbox.requests[0]?.key, text: 'mailing fern@example.test' },
  ]);
});

test('it asks you, and mails nothing again, when the service gives no answer about the mail', async () => {
  const ctx = await setupTest();

  ctx.mailbox.deliver = ctx.hangUntilCut;
  ctx.mailbox.look = () => Promise.resolve({ kind: 'unknown' });

  await ctx.you.act('courier.mail', { to: 'fern@example.test' });

  await waitFor(() => {
    expect(ctx.mailbox.requests).toHaveLength(1);
  });

  const restarted = await ctx.restart([ctx.buildCourier()]);

  await restarted.clock.advance(300_000);

  await waitFor(async () => {
    await restarted.runWorker('kernel.due');

    expect(restarted.notices.map((notice) => notice.result.kind)).toStrictEqual(['sent']);
  });

  const questions = await restarted.capability().act('kernel.questions', { state: 'open' });

  expect({
    requests: ctx.mailbox.requests.length,
    result: restarted.notices[0]?.result,
    questions: questions.kind === 'done' ? questions.value.map((question) => question.reason) : [],
  }).toStrictEqual({
    requests: 1,
    result: expect.objectContaining({ kind: 'sent', outcome: { kind: 'unknown', attempts: 1 } }),
    questions: [expect.objectContaining({ kind: 'unknown-send' })],
  });
});
