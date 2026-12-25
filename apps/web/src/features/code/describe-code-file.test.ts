import { expect, test } from 'bun:test';
import { describeCodeFile } from './describe-code-file.ts';

test.each([
  {
    what: 'a code run',
    madeWith: { type: 'code.run', id: 'run-1' },
    origin: {
      label: 'A code run wrote it',
      forgetNote: 'Forgetting it forgets the whole code run: its output and every file it wrote.',
    },
  },
  { what: 'something else', madeWith: { type: 'garden.bed', id: 'bed-1' }, origin: null },
  { what: 'nothing it knows of', madeWith: null, origin: null },
])('it tells where a file made with $what came from', async (row) => {
  const origin = await describeCodeFile({
    file: 'file-1',
    name: 'plan.csv',
    threadID: 'conversation',
    madeWith: row.madeWith,
  });

  expect(origin).toStrictEqual(row.origin);
});
