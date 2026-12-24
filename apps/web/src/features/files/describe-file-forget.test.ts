import { expect, test } from 'bun:test';
import type { OutputOf } from '@heynixie/contract';
import { runRead } from '../../system/act/run-read.ts';
import type { ReadAct } from '../../system/modules/types.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { describeFileForget } from './describe-file-forget.ts';

type FileFacts = OutputOf<'files.list'>['files'][number];

function setupTest(files: readonly Pick<FileFacts, 'name' | 'madeWith'>[], next: number | null) {
  const stub = buildStubNixie({
    'files.list': {
      files: files.map((file, index) => ({
        file: `file-${String(index)}`,
        mediaType: 'text/csv',
        bytes: 8,
        durationMs: null,
        savedAtMs: 0,
        feature: 'code',
        threadID: 'conversation',
        ...file,
      })),
      next,
    },
    'conversation.read': [
      {
        messageID: 'msg-1',
        atMs: 0,
        author: { kind: 'sender', sender: 'code' },
        state: 'present',
        text: 'The plan.',
        files: ['file-0'],
      },
    ],
  });

  const read: ReadAct = (name, input) => runRead(stub.nixie, name, input);

  return {
    read,
    describe: (type: string, id: string) => describeFileForget({ type, id }, read),
  };
}

test('it forgets the whole code run of a file, and names every file that goes', async () => {
  const run = { type: 'code.run', id: 'run-1' };

  const ctx = setupTest(
    [
      { name: 'plan.csv', madeWith: run },
      { name: null, madeWith: run },
    ],
    null,
  );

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
          'If another code run read one of them, that run loses what it printed. The files that it wrote stay, and so does a full copy of any output past 32 KiB, until you forget that run. They may still hold the words.',
        items: [],
      },
      { sentence: 'The program stays, and so does the caption of each file it sent.', items: [] },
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

test.each([
  ['threads.message', 'The message that brought it stays.'],
  ['garden.bed', 'What it came from stays.'],
])('it forgets a file made with a %s alone', async (type, sentence) => {
  const ctx = setupTest([{ name: 'fence.png', madeWith: { type, id: 'source-1' } }], null);

  const described = await ctx.describe('files.file', 'file-0');

  expect(described).toStrictEqual({
    lines: [
      { sentence: 'Each message in which nixie sent it goes too.', items: [] },
      {
        sentence:
          'If a code run read it, the run loses what it printed. The files that the run wrote stay, and may still hold its words.',
        items: [],
      },
      { sentence, items: [] },
    ],
  });
});

test('it says that the messages which sent a file go with it, when nothing says where it came from', async () => {
  const ctx = setupTest([{ name: 'fence.png', madeWith: null }], null);

  const described = await ctx.describe('files.file', 'file-0');

  expect(described).toStrictEqual({
    lines: [
      { sentence: 'Each message in which nixie sent it goes too.', items: [] },
      {
        sentence:
          'If a code run read it, the run loses what it printed. The files that the run wrote stay, and may still hold its words.',
        items: [],
      },
    ],
  });
});

test.each([
  [
    'threads.message',
    'msg-1',
    'The files it brought go too. A message in which nixie sent one of them stays, without the file:',
    [
      'If a code run read one of them, the run loses what it printed. The files that the run wrote stay, and so does a full copy of any output past 32 KiB, until you forget the run. They may still hold its words.',
    ],
  ],
  [
    'code.run',
    'run-1',
    'A code run wrote these files, and they stay with the run. To forget the run, forget one of them on the Files page:',
    [],
  ],
  ['garden.bed', 'bed-1', 'These files stay:', []],
])(
  'it says what a forgotten message does to its file made with a %s',
  async (type, id, sentence, more) => {
    const ctx = setupTest([{ name: 'plan.csv', madeWith: { type, id } }], null);

    const described = await ctx.describe('threads.message', 'msg-1');

    expect(described).toStrictEqual({
      lines: [
        { sentence, items: ['plan.csv'] },
        ...more.map((line) => ({ sentence: line, items: [] })),
      ],
    });
  },
);

test('it says nothing of a subject that holds no file', async () => {
  const ctx = setupTest([], null);

  const described = await ctx.describe('notebook.note', 'note-1');

  expect(described).toBeNull();
});

test('it still forgets the whole code run when its other files do not load', async () => {
  const ctx = setupTest([{ name: 'plan.csv', madeWith: { type: 'code.run', id: 'run-1' } }], null);

  const described = await describeFileForget({ type: 'files.file', id: 'file-0' }, (name, input) =>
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
          'If another code run read one of them, that run loses what it printed. The files that it wrote stay, and so does a full copy of any output past 32 KiB, until you forget that run. They may still hold the words.',
        items: [],
      },
      { sentence: 'The program stays, and so does the caption of each file it sent.', items: [] },
    ],
    forget: { operation: 'code.forget', input: { run: 'run-1' } },
  });
});
