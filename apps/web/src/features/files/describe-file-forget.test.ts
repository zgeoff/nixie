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
    'code.read-imported': { hasImported: false },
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
    updateValue: stub.updateValue,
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
          'If another code run read one of them, what that run printed goes too, with the full copy of a long output. The files that run wrote stay until you forget it, and may still hold the words.',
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
          'If a code run read it, what that run printed goes too, with the full copy of a long output. The files that run wrote stay until you forget it, and may still hold the words.',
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
          'If a code run read it, what that run printed goes too, with the full copy of a long output. The files that run wrote stay until you forget it, and may still hold the words.',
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
      'If a code run read one of them, what that run printed goes too. The files it wrote stay, and so does the full copy of a long output. They may still hold the words. To take the full copy too, forget the file first, on the Files page.',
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
          'If another code run read one of them, what that run printed goes too, with the full copy of a long output. The files that run wrote stay until you forget it, and may still hold the words.',
        items: [],
      },
    ],
    forget: { operation: 'code.forget', input: { run: 'run-1' } },
  });
});

test.each([
  ['files.file', 'file-0', 'code.run', 'one of them'],
  ['files.file', 'file-0', 'threads.message', 'it'],
  ['threads.message', 'msg-1', 'threads.message', 'one of them'],
])(
  'it says that an imported code run may keep what it printed, when you forget a %s, %s, made with a %s',
  async (type, id, madeWithType, words) => {
    const ctx = setupTest(
      [{ name: 'plan.csv', madeWith: { type: madeWithType, id: 'msg-1' } }],
      null,
    );

    ctx.updateValue('code.read-imported', { hasImported: true });

    const described = await ctx.describe(type, id);

    expect(described?.lines).toContainEqual({
      sentence: `A code run from version 1 that read ${words} may keep what it printed.`,
      items: [],
    });
  },
);

test('it says that an imported code run may keep what it printed when nixie cannot say whether one came over', async () => {
  const ctx = setupTest([{ name: 'plan.csv', madeWith: { type: 'code.run', id: 'run-1' } }], null);

  const described = await describeFileForget({ type: 'files.file', id: 'file-0' }, (name, input) =>
    name === 'code.read-imported' ? Promise.reject(new Error('no answer')) : ctx.read(name, input),
  );

  expect(described?.lines).toContainEqual({
    sentence: 'A code run from version 1 that read one of them may keep what it printed.',
    items: [],
  });
});
