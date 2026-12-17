import { expect, test } from 'bun:test';
import { buildMockWireEvent } from '../test-utils/build-mock-wire-event.ts';
import { isRoutineEvent } from './is-routine-event.ts';

test.each([
  [{ routine: true }, true],
  [{ routine: false }, false],
  [{}, false],
])('it reads an event whose clear part is %o as routine: %p', (clear, expected) => {
  expect(isRoutineEvent(buildMockWireEvent({ clear }))).toBe(expected);
});
