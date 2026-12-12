import { expect, test } from 'bun:test';
import { taskMessageCodec } from './task-message-codec';

function setupTest() {
  const payload = {
    messageID: 'k3vq8m2xpa',
    from: 'sweeper',
    to: 'conversation',
    kind: 'question' as const,
    replyTo: null,
    hop: 2,
    hopLimit: 20,
    wake: true,
    woke: true,
    source: 'task:sweeper',
  };

  return { payload };
}

test('it decodes a message that an earlier release wrote with the event IDs that asked for it', () => {
  const ctx = setupTest();
  const decoded = taskMessageCodec.decode({ ...ctx.payload, onBehalfOf: ['48212'] });

  expect(decoded.onBehalfOf).toStrictEqual(['48212']);
});

test('it decodes a message that names no event IDs, and encodes none', () => {
  const ctx = setupTest();
  const encoded = taskMessageCodec.encode({ ...ctx.payload, opensWait: null });

  expect([taskMessageCodec.decode(encoded).onBehalfOf, 'onBehalfOf' in encoded]).toStrictEqual([
    undefined,
    false,
  ]);
});
