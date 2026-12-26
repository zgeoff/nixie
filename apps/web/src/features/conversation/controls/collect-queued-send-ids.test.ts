import { expect, test } from 'bun:test';
import { buildMockActionRecord } from '../../../system/test-utils/build-mock-action-record.ts';
import { collectQueuedSendIDs } from './collect-queued-send-ids.ts';

test('it collects the queued sends, and leaves the ones that began or ended', () => {
  const sendIDs = collectQueuedSendIDs([
    buildMockActionRecord({
      sends: [
        { sendID: 'send-1', outcome: 'pending', state: 'queued', sources: [] },
        { sendID: 'send-2', outcome: 'pending', state: 'attempting', sources: [] },
      ],
    }),
    buildMockActionRecord({
      sends: [
        { sendID: 'send-3', outcome: 'done', sources: [] },
        { sendID: 'send-4', outcome: 'pending', state: 'queued', sources: [] },
      ],
    }),
  ]);

  expect(sendIDs).toStrictEqual(['send-1', 'send-4']);
});
