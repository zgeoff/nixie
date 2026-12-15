import { expect, test } from 'bun:test';
import { hasQueuedEffect } from './has-queued-effect';

test('it keeps reviewed writes in the same step after approval', () => {
  expect(hasQueuedEffect(['write'], 'task.start/sandbox')).toBe(false);
  expect(hasQueuedEffect(['write', 'fetch'], 'widget.publish')).toBe(false);
  expect(hasQueuedEffect(['read', 'write'], 'device.preview')).toBe(false);
  expect(hasQueuedEffect(['delete'], 'device.layout_remove')).toBe(false);
  expect(hasQueuedEffect(['delete'], 'forget.retry')).toBe(false);
});

test('it queues writes and deletes outside the exact reviewed exceptions', () => {
  expect(hasQueuedEffect(['write'])).toBe(true);
  expect(hasQueuedEffect(['write'], 'task.start/other')).toBe(true);
  expect(hasQueuedEffect(['write'], 'gmail.label')).toBe(true);
  expect(hasQueuedEffect(['delete'], 'widget.write')).toBe(true);
  expect(hasQueuedEffect(['write', 'send'], 'coding.message')).toBe(true);
  expect(hasQueuedEffect(['delete', 'send'], 'phone.forget')).toBe(true);
});
