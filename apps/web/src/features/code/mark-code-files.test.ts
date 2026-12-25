import { expect, test } from 'bun:test';
import { runRead } from '../../system/act/run-read.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { markCodeFiles } from './mark-code-files.ts';

test('it marks each file that was sent to you, and asks about all of them at once', async () => {
  const stub = buildStubNixie({ 'code.read-sent': { sent: ['file-2'] } });

  const files = ['file-1', 'file-2'].map((file) => ({
    file,
    name: 'plan.csv',
    threadID: 'conversation',
    madeWith: null,
  }));

  const marks = await markCodeFiles(files, (name, input) => runRead(stub.nixie, name, input));

  expect({ marks: [...marks], calls: stub.calls }).toStrictEqual({
    marks: [['file-2', 'Sent to you']],
    calls: [{ operation: 'code.read-sent', input: { fileIDs: ['file-1', 'file-2'] } }],
  });
});
