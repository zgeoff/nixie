import { expect, test } from 'bun:test';
import { openFakeOutbox } from './open-fake-outbox.ts';

function setupTest() {
  return {
    outbox: openFakeOutbox(),
    message: {
      id: 'm1',
      to: 'grower@example.test',
      subject: 'Seed order',
      body: 'Kale and chard',
      sentAt: '2030-01-01T00:00:00.000Z',
    },
  };
}

test('it keeps one copy of a message written twice', () => {
  const ctx = setupTest();

  ctx.outbox.write(ctx.message);
  ctx.outbox.write(ctx.message);

  expect(ctx.outbox.sent).toStrictEqual([ctx.message]);
});

test('it refuses a write after close', () => {
  const ctx = setupTest();

  ctx.outbox.close();

  expect(() => {
    ctx.outbox.write(ctx.message);
  }).toThrow('outbox is closed');
});
