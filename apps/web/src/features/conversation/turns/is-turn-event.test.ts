import { expect, test } from 'bun:test';
import { buildMockWireEvent } from '../../../system/test-utils/build-mock-wire-event.ts';
import { isTurnEvent } from './is-turn-event.ts';

test.each([
  ['agent.tool-use-ended', 'conversation', true],
  ['agent.turn-ended', 'conversation', true],
  ['agent.turn-ended', 'thread-7', false],
  ['agent.message', 'conversation', false],
])('it reads the turns again after %s of the thread %s: %p', (eventKind, id, expected) => {
  const event = buildMockWireEvent({ eventKind, subject: { type: 'agent.thread', id } });

  expect(isTurnEvent(event, 'conversation')).toBe(expected);
});
