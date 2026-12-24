import { expect, test } from 'bun:test';
import { buildMockActionRecord } from '../../../system/test-utils/build-mock-action-record.ts';
import { collectQueuedSends } from './collect-queued-sends.ts';

test('it names each send that still waits in the queue, and none that has begun or ended', () => {
  const records = [
    buildMockActionRecord({
      id: 'action-1',
      summary: { sentence: 'Mail the seed list', fields: [] },
      sends: [
        { sendID: 'send-1', outcome: 'pending', state: 'queued', sources: [] },
        { sendID: 'send-2', outcome: 'pending', state: 'attempting', sources: [] },
        { sendID: 'send-3', outcome: 'done', sources: [] },
      ],
    }),
  ];

  expect(collectQueuedSends(records)).toStrictEqual([
    { actionID: 'action-1', sendID: 'send-1', sentence: 'Mail the seed list' },
  ]);
});

test('it leaves out the words of a private action', () => {
  const records = [
    buildMockActionRecord({
      id: 'action-1',
      sends: [{ sendID: 'send-1', outcome: 'pending', state: 'queued', sources: [] }],
    }),
  ];

  expect(collectQueuedSends(records)).toStrictEqual([{ actionID: 'action-1', sendID: 'send-1' }]);
});

test('it leaves out what was asked after the turn you stopped', () => {
  const sends = [{ sendID: 'send-1', outcome: 'pending', state: 'queued', sources: [] }] as const;

  const records = [
    buildMockActionRecord({ id: 'action-1', atMs: 1000, sends: [...sends] }),
    buildMockActionRecord({ id: 'action-2', atMs: 2000, sends: [...sends] }),
  ];

  expect(collectQueuedSends(records, 2000)).toStrictEqual([
    { actionID: 'action-1', sendID: 'send-1' },
  ]);
});
