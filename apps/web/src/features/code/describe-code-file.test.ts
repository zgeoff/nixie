import { expect, test } from 'bun:test';
import type { OutputOf } from '@heynixie/contract';
import { runRead } from '../../system/act/run-read.ts';
import type { ReadAct } from '../../system/modules/types.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { describeCodeFile } from './describe-code-file.ts';

function setupTest() {
  const madeWith = { type: 'code.run', id: 'run-1' };

  const buildFile = (file: string): OutputOf<'files.list'>['files'][number] => ({
    file,
    name: `${file}.csv`,
    mediaType: 'text/csv',
    bytes: 8,
    durationMs: null,
    savedAtMs: 0,
    feature: 'code',
    threadID: 'conversation',
    madeWith,
  });

  const stub = buildStubNixie({
    'files.list': { files: [buildFile('plan'), buildFile('costs')], next: null },
  });

  const read: ReadAct = (name, input) => runRead(stub.nixie, name, input);

  return { ...stub, read, plan: buildFile('plan') };
}

test('it says that a code run wrote the file without listing its siblings', async () => {
  const ctx = setupTest();

  const origin = await describeCodeFile(ctx.plan);

  expect(origin).toStrictEqual({
    label: 'A code run wrote it',
  });

  expect(ctx.calls).toStrictEqual([]);
});

test.each([
  ['something else', { type: 'garden.bed', id: 'bed-1' }],
  ['nothing it knows of', null],
])('it says nothing of a file made with %s', async (_case, madeWith) => {
  const ctx = setupTest();

  const origin = await describeCodeFile({ ...ctx.plan, madeWith });

  expect(origin).toBeNull();
  expect(ctx.calls).toStrictEqual([]);
});
