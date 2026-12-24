import { expect, test } from 'bun:test';
import { buildMockWireEvent } from '../../system/test-utils/build-mock-wire-event.ts';
import { shouldReadRefusal } from './should-read-refusal.ts';

test.each([
  ['a refused call while none shows', { threadID: 'conversation', outcome: 'refused' }, null, true],
  [
    'a call that went well while none shows',
    { threadID: 'conversation', outcome: 'done' },
    null,
    false,
  ],
  [
    'a call that went well after a refused one',
    { threadID: 'conversation', outcome: 'done' },
    'action-1',
    true,
  ],
  ["a task's refused call", { threadID: 'tasks/task-1', outcome: 'refused' }, null, false],
])('it answers for %s', (_name, call, refusedActionID, expected) => {
  const event = buildMockWireEvent({
    eventKind: 'agent.tool-use-ended',
    subject: { type: 'agent.thread', id: call.threadID },
    clear: { outcome: call.outcome },
  });

  expect(shouldReadRefusal(event, refusedActionID)).toBe(expected);
});

test('it answers no for an event that ends no call', () => {
  const event = buildMockWireEvent({
    eventKind: 'agent.input',
    subject: { type: 'agent.thread', id: 'conversation' },
  });

  expect(shouldReadRefusal(event, 'action-1')).toBe(false);
});
