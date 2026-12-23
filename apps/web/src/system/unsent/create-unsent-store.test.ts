import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { buildStubDevice } from '../test-utils/build-stub-device.ts';
import { DISCARDS_KEY } from './constants.ts';
import { createUnsentStore } from './create-unsent-store.ts';
import { parseUnsentMessage } from './parse-unsent-message.ts';

function setupTest() {
  const device = buildStubDevice();

  return {
    device,
    first: createUnsentStore(device.buildTab()),
    second: createUnsentStore(device.buildTab()),
    buildMessage: (clientActionID: string, order: number) => {
      const message = parseUnsentMessage(
        JSON.stringify({ clientActionID, operation: 'conversation.post', text: 'Ferns.', order }),
      );

      invariant(message !== null, 'the message parses');

      return message;
    },
  };
}

test('it lists what two tabs wrote at once, in the order you wrote them', () => {
  const ctx = setupTest();

  ctx.second.put(ctx.buildMessage('press-2', 2));
  ctx.first.put(ctx.buildMessage('press-1', 1));

  expect(ctx.first.list().map((message) => message.clientActionID)).toStrictEqual([
    'press-1',
    'press-2',
  ]);
});

test('it keeps a message in this page alone when the browser refuses to store it', () => {
  const ctx = setupTest();

  ctx.device.refuses.texts = true;

  ctx.first.put(ctx.buildMessage('press-1', 1));

  expect({
    first: ctx.first.list().length,
    second: ctx.second.list().length,
    isStored: ctx.first.isStored('press-1'),
  }).toStrictEqual({ first: 1, second: 0, isStored: false });
});

test('it changes no message that another tab removed', () => {
  const ctx = setupTest();

  ctx.first.put(ctx.buildMessage('press-1', 1));
  ctx.second.remove('press-1');
  ctx.first.update('press-1', { failures: 1 });

  expect(ctx.first.list()).toStrictEqual([]);
});

test('it leaves out a discarded message that another tab writes again', () => {
  const ctx = setupTest();
  const message = ctx.buildMessage('press-1', 1);

  ctx.first.put(message);
  ctx.second.discard('press-1');
  ctx.first.put(message);

  expect(ctx.first.list()).toStrictEqual([]);
});

test('it keeps the newest 500 discards', () => {
  const ctx = setupTest();

  ctx.device.texts.set(
    DISCARDS_KEY,
    JSON.stringify(Array.from({ length: 500 }, (_, index) => `old-${String(index)}`)),
  );

  ctx.first.discard('press-1');

  expect(ctx.device.texts.get(DISCARDS_KEY)).toBe(
    JSON.stringify([
      ...Array.from({ length: 499 }, (_, index) => `old-${String(index + 1)}`),
      'press-1',
    ]),
  );
});

test('it stores nothing of a discarded message that takes a new ID in another tab', () => {
  const ctx = setupTest();
  const message = ctx.buildMessage('press-1', 1);

  ctx.first.put(message);
  ctx.second.discard('press-1');
  ctx.first.put({ ...message, clientActionID: 'press-1.1' });

  expect([...ctx.device.texts.keys()]).toStrictEqual([DISCARDS_KEY]);
});
