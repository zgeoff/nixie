import { expectTypeOf, test } from 'bun:test';
import type { InputOf } from '@heynixie/contract';
import type { InboxID } from '../../system/types.ts';
import type { ThreadID } from './types.ts';

test('it keeps the ID of a thread apart from the ID of an inbox', () => {
  expectTypeOf<ThreadID>().not.toExtend<InboxID>();
  expectTypeOf<InboxID>().not.toExtend<ThreadID>();
});

test('it lets an operation that reads a thread take no ID of an inbox', () => {
  expectTypeOf<InboxID>().not.toExtend<InputOf<'conversation.read-thread'>['threadID']>();
});
