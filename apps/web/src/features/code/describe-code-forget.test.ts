import { expect, test } from 'bun:test';
import type { OutputOf } from '@heynixie/contract';
import { runRead } from '../../system/act/run-read.ts';
import type { ReadAct } from '../../system/modules/types.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { describeCodeForget } from './describe-code-forget.ts';

type FileFacts = OutputOf<'files.list'>['files'][number];

function setupTest(
  files: readonly Pick<FileFacts, 'name' | 'madeWith'>[],
  next: number | null = null,
) {
  const stub = buildStubNixie({
    'files.list': {
      files: files.map((file, index) => ({
        file: `file-${String(index)}`,
        mediaType: 'text/csv',
        bytes: 8,
        durationMs: null,
        savedAtMs: 0,
        feature: 'garden',
        threadID: 'conversation',
        ...file,
      })),
      next,
    },
  });

  const read: ReadAct = (name, input) => runRead(stub.nixie, name, input);

  return { read, describe: (type: string, id: string) => describeCodeForget({ type, id }, read) };
}

test('it forgets the whole code run of a file, and names every file that goes', async () => {
  const run = { type: 'code.run', id: 'run-1' };

  const ctx = setupTest([
    { name: 'plan.csv', madeWith: run },
    { name: null, madeWith: run },
  ]);

  const described = await ctx.describe('files.file', 'file-0');

  expect(described).toStrictEqual({
    lines: [
      {
        sentence:
          'A code run wrote this file, so nixie forgets the whole run: its output, each message that sent one of its files, and every file it wrote:',
        items: ['plan.csv', 'a file with a damaged record'],
      },
      {
        sentence:
          'If another code run read one of them, that run loses what it printed. The files that it wrote stay, and may still hold the words.',
        items: [],
      },
    ],
    forget: { operation: 'code.forget', input: { run: 'run-1' } },
  });
});

test('it says when a code run wrote more files than it names', async () => {
  const ctx = setupTest([{ name: 'plan.csv', madeWith: { type: 'code.run', id: 'run-1' } }], 40);

  const described = await ctx.describe('files.file', 'file-0');

  expect(described?.lines[1]).toStrictEqual({
    sentence: 'It wrote more files than these.',
    items: [],
  });
});

test('it still forgets the whole code run when its other files do not load', async () => {
  const ctx = setupTest([{ name: 'plan.csv', madeWith: { type: 'code.run', id: 'run-1' } }]);

  const described = await describeCodeForget({ type: 'files.file', id: 'file-0' }, (name, input) =>
    'madeWith' in input ? Promise.reject(new Error('no answer')) : ctx.read(name, input),
  );

  expect(described).toStrictEqual({
    lines: [
      {
        sentence:
          'A code run wrote this file, so nixie forgets the whole run: its output, each message that sent one of its files, and every file it wrote:',
        items: [],
      },
      { sentence: 'nixie could not list the files it wrote.', items: [] },
      {
        sentence:
          'If another code run read one of them, that run loses what it printed. The files that it wrote stay, and may still hold the words.',
        items: [],
      },
    ],
    forget: { operation: 'code.forget', input: { run: 'run-1' } },
  });
});

test.each([
  [
    'files.file',
    'If a code run read it, the run loses what it printed. The files that the run wrote stay, and may still hold its words.',
  ],
  [
    'threads.message',
    'If a code run read one of the files it brought, the run loses what it printed. The files that the run wrote stay, and may still hold its words.',
  ],
])('it says what a run that read a forgotten %s loses', async (type, sentence) => {
  const ctx = setupTest([{ name: 'plan.csv', madeWith: { type: 'threads.message', id: 'msg-1' } }]);

  const described = await ctx.describe(type, 'source-1');

  expect(described).toStrictEqual({ lines: [{ sentence, items: [] }] });
});

test.each(['threads.message', 'notebook.note'])(
  'it says nothing of a %s that brought no file',
  async (type) => {
    const ctx = setupTest([]);

    const described = await ctx.describe(type, 'source-1');

    expect(described).toBeNull();
  },
);
