import { expectTypeOf, test } from 'bun:test';
import type { InboxID } from '../../system/types.ts';
import type { ThreadRead } from './threads/types.ts';
import type { ThreadID } from './types.ts';

test('it keeps the ID of a thread apart from the ID of an inbox', () => {
  expectTypeOf<ThreadID>().not.toExtend<InboxID>();
  expectTypeOf<InboxID>().not.toExtend<ThreadID>();
});

test('it types the ID of a thread and of each inbox where a page reads them', () => {
  expectTypeOf<ThreadRead['thread']['threadID']>().toEqualTypeOf<ThreadID>();
  expectTypeOf<ThreadRead['thread']['participants'][number]['inboxID']>().toEqualTypeOf<InboxID>();
});
