import { expect, test } from 'bun:test';
import { buildMockWireEvent } from '../../system/test-utils/build-mock-wire-event.ts';
import { shouldReadTrouble } from './should-read-trouble.ts';

test.each([
  ['a failed turn', 'agent.turn-ended', { outcome: 'failed' }, true],
  ['a turn that finished', 'agent.turn-ended', { outcome: 'finished' }, false],
  ['a failed summary', 'agent.request-ended', { purpose: 'compaction', outcome: 'failed' }, true],
  ['a failed request', 'agent.request-ended', { purpose: 'turn', outcome: 'failed' }, false],
  ['a turn that began', 'agent.input', {}, false],
  ['a fresh start', 'agent.cleared', { reason: 'fresh' }, true],
  ['a transcript cleared to rebuild it', 'agent.cleared', { reason: 'import' }, false],
])('it answers for %s while nothing is wrong', (_name, eventKind, clear, expected) => {
  const event = buildMockWireEvent({
    eventKind,
    subject: { type: 'agent.thread', id: 'conversation' },
    clear,
  });

  expect(
    shouldReadTrouble(event, { failedTurnEventID: null, failedSummaries: 0 }, 'conversation'),
  ).toBe(expected);
});

test.each([
  ['a turn that began', 'agent.input'],
  ['a summary that worked', 'agent.compacted'],
  ['a rebuilt transcript', 'agent.renewed'],
])('it reads again on %s while something is wrong', (_name, eventKind) => {
  const event = buildMockWireEvent({
    eventKind,
    subject: { type: 'agent.thread', id: 'conversation' },
  });

  expect(
    shouldReadTrouble(event, { failedTurnEventID: null, failedSummaries: 1 }, 'conversation'),
  ).toBe(true);
});

test('it reads nothing for a failed turn of another thread', () => {
  const event = buildMockWireEvent({
    eventKind: 'agent.turn-ended',
    subject: { type: 'agent.thread', id: 'thread-1' },
    clear: { outcome: 'failed' },
  });

  expect(
    shouldReadTrouble(event, { failedTurnEventID: 'event-1', failedSummaries: 0 }, 'conversation'),
  ).toBe(false);
});
