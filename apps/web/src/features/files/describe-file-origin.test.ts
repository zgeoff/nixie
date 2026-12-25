import { expect, test } from 'bun:test';
import { describeFileOrigin } from './describe-file-origin.ts';

test.each([
  {
    what: 'a message',
    madeWith: { type: 'threads.message', id: 'msg-1' },
    origin: { label: 'It came with a message' },
  },
  { what: 'something else', madeWith: { type: 'garden.bed', id: 'bed-1' }, origin: null },
  { what: 'nothing it knows of', madeWith: null, origin: null },
])('it tells where a file made with $what came from', async (row) => {
  const origin = await describeFileOrigin({
    file: 'file-1',
    name: 'plan.csv',
    threadID: 'conversation',
    madeWith: row.madeWith,
  });

  expect(origin).toStrictEqual(row.origin);
});
