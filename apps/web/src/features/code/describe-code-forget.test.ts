import { expect, test } from 'bun:test';
import type { OutputOf } from '@heynixie/contract';
import { runRead } from '../../system/act/run-read.ts';
import type { ReadAct } from '../../system/modules/types.ts';
import { buildMockActionRecord } from '../../system/test-utils/build-mock-action-record.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { describeCodeForget } from './describe-code-forget.ts';

type FileFacts = OutputOf<'files.list'>['files'][number];

type ActionResult = OutputOf<'kernel.result'>['result'];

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

  return {
    read,
    describe: (type: string, id: string) => describeCodeForget({ type, id }, read),

    // Sets the one action that nixie knows, and what came back from it.
    setAction: (record: Parameters<typeof buildMockActionRecord>[0], result: ActionResult) => {
      stub.updateValue('kernel.activity', {
        records: [buildMockActionRecord({ id: 'action-1', ...record })],
        nextAfterSeq: 1,
        nextBeforeSeq: null,
        hasMore: false,
        isStoppedEarly: false,
      });

      stub.updateValue('kernel.result', {
        result,
        input: { kind: 'present', value: {} },
        card: null,
      });
    },
  };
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
          'Forgetting a file forgets the whole code run: its output and all 2 of its files.',
        items: ['plan.csv', 'a file with a damaged record'],
      },
      { sentence: "The program and the captions stay in nixie's own record.", items: [] },
    ],
    forget: { operation: 'code.forget', input: { run: 'run-1' } },
  });
});

test('it says when a code run wrote more files than it names', async () => {
  const ctx = setupTest([{ name: 'plan.csv', madeWith: { type: 'code.run', id: 'run-1' } }], 40);

  const described = await ctx.describe('files.file', 'file-0');

  expect(described?.lines).toStrictEqual([
    {
      sentence: 'Forgetting a file forgets the whole code run: its output and all of its files.',
      items: ['plan.csv'],
    },
    { sentence: 'It wrote more files than these.', items: [] },
    { sentence: "The program and the captions stay in nixie's own record.", items: [] },
  ]);
});

test('it still forgets the whole code run when its other files do not load', async () => {
  const ctx = setupTest([{ name: 'plan.csv', madeWith: { type: 'code.run', id: 'run-1' } }]);

  const described = await describeCodeForget({ type: 'files.file', id: 'file-0' }, (name, input) =>
    'madeWith' in input ? Promise.reject(new Error('no answer')) : ctx.read(name, input),
  );

  expect(described).toStrictEqual({
    lines: [
      {
        sentence: 'Forgetting a file forgets the whole code run: its output and all of its files.',
        items: [],
      },
      { sentence: 'nixie could not list the files it wrote.', items: [] },
      { sentence: "The program and the captions stay in nixie's own record.", items: [] },
    ],
    forget: { operation: 'code.forget', input: { run: 'run-1' } },
  });
});

test.each([
  {
    name: 'its file',
    files: [{ name: 'plan.csv', madeWith: { type: 'code.run', id: 'run-1' } }],
    sentence: 'nixie forgets the whole code run: its output and all 1 of its files.',
    items: ['plan.csv'],
  },
  {
    name: 'no file, because it wrote none',
    files: [],
    sentence: 'nixie forgets the whole code run: its output.',
    items: [],
  },
])('it forgets the whole code run from its action, and names $name', async (row) => {
  const ctx = setupTest(row.files);

  ctx.setAction(
    { operation: 'code.run', result: 'done' },
    { kind: 'done', actionID: 'action-1', value: { kind: 'ran', run: 'run-1' } },
  );

  const described = await ctx.describe('kernel.action', 'action-1');

  expect(described).toStrictEqual({
    lines: [
      { sentence: row.sentence, items: row.items },
      { sentence: "The program and the captions stay in nixie's own record.", items: [] },
    ],
    forget: { operation: 'code.forget', input: { run: 'run-1' } },
  });
});

test('it takes the action alone, and says what stays, once the result of a code run is gone', async () => {
  const ctx = setupTest([]);

  ctx.setAction(
    { operation: 'code.run', result: 'done' },
    {
      kind: 'failed',
      actionID: 'action-1',
      reason: 'the result of this action expired: it is old enough that it was removed',
    },
  );

  const described = await ctx.describe('kernel.action', 'action-1');

  expect(described).toStrictEqual({
    lines: [
      {
        sentence:
          'The result of this run is gone already, so nixie forgets only its record of the run. Any file the run wrote stays, and so does the full copy of a long output. If the run wrote a file, forget that file on the Files page to take those too.',
        items: [],
      },
    ],
  });
});

test('it takes the action alone, and says how to take the rest, while the result of a code run is private', async () => {
  const ctx = setupTest([]);

  ctx.setAction(
    { operation: 'code.run', result: 'done' },
    { kind: 'failed', actionID: 'action-1', reason: 'it is private', isPrivate: true },
  );

  const described = await ctx.describe('kernel.action', 'action-1');

  expect(described).toStrictEqual({
    lines: [
      {
        sentence:
          'The result of this run is private, so nixie forgets only its record of the run. Any file the run wrote stays, and so does the full copy of a long output. To take those too, choose Keep, press Show private, and then forget it.',
        items: [],
      },
    ],
  });
});

test('it says what stays when a code run finishes while you decide', async () => {
  const ctx = setupTest([]);

  ctx.setAction({ operation: 'code.run', result: 'preparing' }, null);

  const described = await ctx.describe('kernel.action', 'action-1');

  expect(described).toStrictEqual({
    lines: [
      {
        sentence:
          'This code run is still going. If it finishes before you forget it, any file it wrote and any full copy of a long output stay. To take them too, choose Keep, and forget it once it has finished.',
        items: [],
      },
    ],
  });
});

test('it says that files may stay when nixie cannot read what came back from a code run', async () => {
  const ctx = setupTest([]);

  ctx.setAction({ operation: 'code.run', result: 'done' }, null);

  const described = await describeCodeForget(
    { type: 'kernel.action', id: 'action-1' },
    (name, input) =>
      name === 'kernel.result' ? Promise.reject(new Error('no answer')) : ctx.read(name, input),
  );

  expect(described).toStrictEqual({
    lines: [
      {
        sentence:
          "nixie couldn't check what this run wrote, so its files may stay. You can forget them on the Files page.",
        items: [],
      },
    ],
  });
});

test('it takes the action alone when nixie cannot list the files that the code run wrote', async () => {
  const ctx = setupTest([]);

  ctx.setAction(
    { operation: 'code.run', result: 'done' },
    { kind: 'done', actionID: 'action-1', value: { kind: 'ran', run: 'run-1' } },
  );

  const described = await describeCodeForget(
    { type: 'kernel.action', id: 'action-1' },
    (name, input) =>
      name === 'files.list' ? Promise.reject(new Error('no answer')) : ctx.read(name, input),
  );

  expect(described).toStrictEqual({
    lines: [
      {
        sentence:
          "nixie couldn't check what this run wrote, so its files may stay. You can forget them on the Files page.",
        items: [],
      },
    ],
  });
});

test.each([
  { name: 'a code run that waits for an answer', operation: 'code.run', result: 'asked' as const },
  { name: 'a code run that failed', operation: 'code.run', result: 'failed' as const },
  { name: 'a code run that was refused', operation: 'code.run', result: 'refused' as const },
  { name: 'a code run that never ran', operation: 'code.run', result: 'denied' as const },
  { name: 'another action', operation: 'garden.water', result: 'done' as const },
])('it says nothing of $name', async (row) => {
  const ctx = setupTest([]);

  ctx.setAction(
    { operation: row.operation, result: row.result },
    { kind: 'done', actionID: 'action-1', value: { kind: 'ran', run: 'run-1' } },
  );

  const described = await ctx.describe('kernel.action', 'action-1');

  expect(described).toBeNull();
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
