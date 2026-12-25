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

test('it leaves out every file made with the forgotten one when the forget took them all', () => {
  const ctx = setupTest();
  const plan = ctx.buildFile('plan', { type: 'code.run', id: 'run-1' });
  const costs = ctx.buildFile('costs', { type: 'code.run', id: 'run-1' });
  const beds = ctx.buildFile('beds', { type: 'code.run', id: 'run-2' });

  // the same ID under another type is another thing
  const seeds = ctx.buildFile('seeds', { type: 'garden.order', id: 'run-1' });
  const left = omitForgottenFiles({ files: [plan, costs, beds, seeds], next: 41 }, plan, true);

  expect(left).toStrictEqual({ files: [beds, seeds], next: 41 });
});

test('it leaves out the forgotten file alone when the forget took no more', () => {
  const ctx = setupTest();
  const plan = ctx.buildFile('plan', { type: 'garden.order', id: 'order-1' });
  const costs = ctx.buildFile('costs', { type: 'garden.order', id: 'order-1' });
  const left = omitForgottenFiles({ files: [plan, costs], next: null }, plan, false);

  expect(left).toStrictEqual({ files: [costs], next: null });
});

test('it keeps the other files that nothing else was made with', () => {
  const ctx = setupTest();
  const plan = ctx.buildFile('plan', null);
  const costs = ctx.buildFile('costs', null);
  const left = omitForgottenFiles({ files: [plan, costs], next: null }, plan, true);

  expect(left).toStrictEqual({ files: [costs], next: null });
});
