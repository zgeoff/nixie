import { expect, test } from 'bun:test';
import { startTestLog } from '../test-utils/start-test-log';
import { readRecordAttachmentSizes } from './read-record-attachment-sizes';
import { writeRecords } from './write-records';

function setupTest() {
  return startTestLog();
}

test('it gives the count of bytes of each attachment of each record, in the order written', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.log, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:aa11' },
      erasable: { text: 'two sketches' },
      attachments: [new Uint8Array(300), new Uint8Array(7)],
    },
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:aa11' },
      erasable: { text: 'no sketch' },
    },
  ]);

  const sizes = await readRecordAttachmentSizes(ctx.log, [1, 2]);

  expect([...sizes]).toStrictEqual([
    [1, [300, 7]],
    [2, []],
  ]);
});
