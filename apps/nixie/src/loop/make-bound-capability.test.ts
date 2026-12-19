import { expect, test } from 'bun:test';
import { makeBoundCapability } from './make-bound-capability.ts';

test('it answers a call made before the host binds as stopped', async () => {
  const capability = makeBoundCapability(() => null);

  const result = await capability.actUnchecked('conversation.post', { text: 'Too early.' });

  expect(result).toStrictEqual({ kind: 'stopped', hasBegun: false });
});

test('it lists no tool before the host binds', () => {
  const capability = makeBoundCapability(() => null);

  expect(capability.list()).toStrictEqual([]);
});

test('it answers a look for an action made before the host binds as stopped', async () => {
  const capability = makeBoundCapability(() => null);

  const found = await capability.findAction('conversation.post', 'thread-1/call-1');

  expect(found).toStrictEqual({ kind: 'stopped', hasBegun: false });
});
