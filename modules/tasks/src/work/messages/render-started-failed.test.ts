import { expect, test } from 'bun:test';
import { renderStartedFailed } from './render-started-failed.ts';

test('it says why, with the last error', () => {
  expect(
    renderStartedFailed({ name: 'Prune roses', text: 'No model answered.', lastError: 'HTTP 500' }),
  ).toBe(
    'The task "Prune roses", which you started, failed and did no more work.\n\nNo model answered. The last error:\nHTTP 500',
  );
});
