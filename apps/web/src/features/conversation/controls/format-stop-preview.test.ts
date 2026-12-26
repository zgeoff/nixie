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
    'When this list loaded, 2 actions were queued — mail.send, calendar.create.',
    'Stop cancels listed actions that are still queued. It also cancels later approvals for this conversation that are still waiting to run.',
    'Already started, so it runs to its outcome: web.fetch.',
  ]);
});

test('it warns about later approvals even when nothing was queued', () => {
  const lines = formatStopPreview([
    buildMockActionRecord({ sends: [{ sendID: 'send-1', outcome: 'done', sources: [] }] }),
  ]);

  expect(lines).toStrictEqual([
    'Nothing was queued when this list loaded.',
    'Stop cancels listed actions that are still queued. It also cancels later approvals for this conversation that are still waiting to run.',
  ]);
});

test('it counts one queued action in the singular', () => {
  const lines = formatStopPreview([
    buildMockActionRecord({
      operation: 'mail.send',
      sends: [{ sendID: 'send-1', outcome: 'pending', state: 'queued', sources: [] }],
    }),
  ]);

  expect(lines).toStrictEqual([
    'When this list loaded, 1 action was queued — mail.send.',
    'Stop cancels listed actions that are still queued. It also cancels later approvals for this conversation that are still waiting to run.',
  ]);
});
