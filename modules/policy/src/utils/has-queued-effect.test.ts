import { expect, test } from 'bun:test';
import { hasQueuedEffect } from './has-queued-effect';

test.each([
  { tool: 'task.start/sandbox', effects: ['write'], queued: false },
  { tool: 'widget.publish', effects: ['write', 'fetch'], queued: false },
  { tool: 'device.preview', effects: ['read', 'write'], queued: false },
  { tool: 'device.layout_remove', effects: ['delete'], queued: false },
  { tool: 'forget.retry', effects: ['delete'], queued: false },
  { tool: undefined, effects: ['write'], queued: true },
  { tool: 'task.start/other', effects: ['write'], queued: true },
  { tool: 'gmail.label', effects: ['write'], queued: true },
  { tool: 'widget.write', effects: ['delete'], queued: true },
  { tool: 'coding.message', effects: ['write', 'send'], queued: true },
  { tool: 'phone.forget', effects: ['delete', 'send'], queued: true },
] as const)('it checks whether to queue $tool for $effects', (row) => {
  expect(hasQueuedEffect(row.effects, row.tool)).toBe(row.queued);
});
