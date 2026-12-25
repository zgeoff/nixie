import { expect, test } from 'bun:test';
import type { OutputOf } from '@heynixie/contract';
import { runRead } from '../../system/act/run-read.ts';
import type { ReadAct } from '../../system/modules/types.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { describeMessageForget } from './describe-message-forget.ts';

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

  return { describe: (type: string, id: string) => describeMessageForget({ type, id }, read) };
}

test('it names each file that the message sent and did not bring, which stays', async () => {
  const ctx = setupTest([{ name: 'plan.csv', madeWith: { type: 'garden.bed', id: 'bed-1' } }]);

  const described = await ctx.describe('threads.message', 'msg-1');

  expect(described).toStrictEqual({
    lines: [
      {
        sentence: 'These files stay. To forget one too, forget it on the Files page:',
        items: ['plan.csv'],
      },
    ],
  });
});

test('it says nothing of a file that the message brought', async () => {
  const ctx = setupTest([{ name: 'plan.csv', madeWith: { type: 'threads.message', id: 'msg-1' } }]);

  const described = await ctx.describe('threads.message', 'msg-1');

  expect(described).toBeNull();
});

test('it says nothing of what is no message', async () => {
  const ctx = setupTest([]);

  const described = await ctx.describe('notebook.note', 'note-1');

  expect(described).toBeNull();
});
