import { expect, test } from 'bun:test';
import type { OutputOf } from '@heynixie/contract';
import { omitForgottenFiles } from './omit-forgotten-files.ts';

type FileFacts = OutputOf<'files.list'>['files'][number];

function setupTest() {
  return {
    buildFile: (file: string, madeWith: FileFacts['madeWith']): FileFacts => ({
      file,
      name: `${file}.csv`,
      mediaType: 'text/csv',
      bytes: 8,
      durationMs: null,
      savedAtMs: 0,
      feature: 'garden',
      threadID: 'conversation',
      madeWith,
    }),
  };
}

test('it leaves out only the forgotten file when two share a maker', () => {
  const ctx = setupTest();
  const plan = ctx.buildFile('plan', { type: 'code.run', id: 'run-1' });
  const costs = ctx.buildFile('costs', { type: 'code.run', id: 'run-1' });
  const beds = ctx.buildFile('beds', { type: 'code.run', id: 'run-2' });
  const left = omitForgottenFiles({ files: [plan, costs, beds], next: 41 }, plan);

  expect(left).toStrictEqual({ files: [costs, beds], next: 41 });
});
