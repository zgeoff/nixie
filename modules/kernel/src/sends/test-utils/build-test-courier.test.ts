import { expect, test } from 'bun:test';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import { buildTestCourier } from './build-test-courier.ts';
import type { Mailbox } from './build-test-courier.ts';

test('it returns the message ID the mail service answered, and notes the send', async () => {
  const mailbox: Mailbox = {
    deliver: () => Promise.resolve('msg-1'),
    look: () => Promise.resolve({ kind: 'missing' }),
    file: () => Promise.resolve(),
    requests: [],
    looks: [],
  };

  const courier = buildTestCourier(mailbox);

  const testHost = await startTestHost({ features: [courier] });

  const result = await testHost
    .capability(['courier.mail'])
    .act('courier.mail', { to: 'fern@example.test' }, { waitForOutcomeMs: 5000 });

  const notes = await testHost.read(courier, (tx) =>
    tx.db.selectFrom('courier_notes').select(['send_key', 'text']).execute(),
  );

  const received: unknown = { result, notes };

  expect(received).toStrictEqual({
    result: expect.objectContaining({ kind: 'done', value: { messageID: 'msg-1' } }),
    notes: [{ send_key: mailbox.requests[0]?.key, text: 'mailing fern@example.test' }],
  });
});
