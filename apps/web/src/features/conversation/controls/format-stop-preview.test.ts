import { expect, test } from 'bun:test';
import { buildMockActionRecord } from '../../../system/test-utils/build-mock-action-record.ts';
import { formatStopPreview } from './format-stop-preview.ts';

test('it lists the queued actions a stop cancels and the started ones that run on', () => {
  const lines = formatStopPreview([
    buildMockActionRecord({
      operation: 'mail.send',
      sends: [{ sendID: 'send-1', outcome: 'pending', state: 'queued', sources: [] }],
    }),
    buildMockActionRecord({
      operation: 'calendar.create',
      sends: [{ sendID: 'send-2', outcome: 'pending', state: 'queued', sources: [] }],
    }),
    buildMockActionRecord({
      operation: 'web.fetch',
      sends: [{ sendID: 'send-3', outcome: 'pending', state: 'attempting', sources: [] }],
    }),
  ]);

  expect(lines).toStrictEqual([
    'The stop cancels 2 actions not yet started: mail.send, calendar.create.',
    'Already started, so it runs to its outcome: web.fetch.',
  ]);
});

test('it says a stop cancels nothing when no action waits', () => {
  const lines = formatStopPreview([
    buildMockActionRecord({ sends: [{ sendID: 'send-1', outcome: 'done', sources: [] }] }),
  ]);

  expect(lines).toStrictEqual(['The stop cancels no queued action.']);
});

test('it counts one queued action in the singular', () => {
  const lines = formatStopPreview([
    buildMockActionRecord({
      operation: 'mail.send',
      sends: [{ sendID: 'send-1', outcome: 'pending', state: 'queued', sources: [] }],
    }),
  ]);

  expect(lines).toStrictEqual(['The stop cancels 1 action not yet started: mail.send.']);
});
