import { expect, test } from 'bun:test';
import { buildMockWireEvent } from '../../system/test-utils/build-mock-wire-event.ts';
import { shouldReadRefusal } from './should-read-refusal.ts';

test.each([
  ['a refused call', 'refused', false],
  ['a call that went well while a refusal may show', 'done', true],
])('it reads the transcript again after %s', (_name, outcome, mayShowRefusal) => {
  const event = buildMockWireEvent({
    eventKind: 'agent.tool-use-ended',
    subject: { type: 'agent.thread', id: 'conversation' },
    clear: { outcome },
  });

  expect(shouldReadRefusal(event, mayShowRefusal)).toBe(true);
});

test.each([
  ['a call that went well while no refusal shows', 'agent.tool-use-ended', 'conversation', 'done'],
  ["a task's refused call", 'agent.tool-use-ended', 'tasks/task-1', 'refused'],
  ['an event that ends no call', 'agent.input', 'conversation', 'refused'],
])('it reads nothing after %s', (_name, eventKind, threadID, outcome) => {
  const event = buildMockWireEvent({
    eventKind,
    subject: { type: 'agent.thread', id: threadID },
    clear: { outcome },
  });

  expect(shouldReadRefusal(event, false)).toBe(false);
});
