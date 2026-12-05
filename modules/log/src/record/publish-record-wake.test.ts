import { expect, mock, test } from 'bun:test';
import { startTestLog } from '../test-utils/start-test-log';
import { publishRecordWake } from './publish-record-wake';
import { subscribeToRecordCommits } from './subscribe-to-record-commits';

test('it wakes each record subscriber with no record written', async () => {
  const started = await startTestLog();

  const onRecords = mock<() => void>();

  subscribeToRecordCommits(started.writer, onRecords);
  publishRecordWake(started.writer);

  expect(onRecords).toHaveBeenCalledOnce();
});
