import { expect, test } from 'bun:test';
import type { OutputOf } from '@heynixie/contract';
import { runRead } from '../../system/act/run-read.ts';
import type { ReadAct } from '../../system/modules/types.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { describeFileForget } from './describe-file-forget.ts';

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

  return { describe: (type: string, id: string) => describeFileForget({ type, id }, read) };
}

test.each([
  ['garden.bed', []],
  ['threads.message', [{ sentence: 'The message that brought it stays.', items: [] }]],
])(
  'it says what a forget of a file made with a %s takes, and names what made it',
  async (type, more) => {
    const madeWith = { type, id: 'source-1' };
    const ctx = setupTest([{ name: 'fence.png', madeWith }]);

    const described = await ctx.describe('files.file', 'file-0');

    expect(described).toStrictEqual({
      lines: [{ sentence: 'Each message in which nixie sent it goes too.', items: [] }, ...more],
      madeWith,
    });
  },
);

test('it says that the messages which sent a file go with it, when nothing says where it came from', async () => {
  const ctx = setupTest([{ name: 'fence.png', madeWith: null }]);

  const described = await ctx.describe('files.file', 'file-0');

  expect(described).toStrictEqual({
    lines: [{ sentence: 'Each message in which nixie sent it goes too.', items: [] }],
  });
});

test('it names the files that go with the message that brought them, and says when there are more', async () => {
  const madeWith = { type: 'threads.message', id: 'msg-1' };

  const ctx = setupTest(
    [
      { name: 'plan.csv', madeWith },
      { name: null, madeWith },
    ],
    40,
  );

  const described = await ctx.describe('threads.message', 'msg-1');

  expect(described).toStrictEqual({
    lines: [
      {
        sentence:
          'The files it brought go too. A message in which nixie sent one of them stays, without the file:',
        items: ['plan.csv', 'a file with a damaged record'],
      },
      { sentence: 'It brought more files than these.', items: [] },
    ],
  });
});

test.each(['threads.message', 'notebook.note'])(
  'it says nothing of a %s that brought no file',
  async (type) => {
    const ctx = setupTest([]);

    const described = await ctx.describe(type, 'source-1');

    expect(described).toBeNull();
  },
);
