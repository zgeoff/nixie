import { expect, test } from 'bun:test';
import { toThreadRef } from './to-thread-ref.ts';

test('it names a thread by the agent thread subject type', () => {
  expect(toThreadRef('thread-1')).toStrictEqual({ type: 'threads.thread', id: 'thread-1' });
});
