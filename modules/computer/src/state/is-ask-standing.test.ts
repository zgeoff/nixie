import { expect, test } from 'bun:test';
import { isAskStanding } from './is-ask-standing.ts';

test.each([
  [999, true],
  [1000, false],
])('it says at %i whether an ask that lapses at 1000 stands', (nowMs, expected) => {
  const control = {
    desktop_id: 'desk',
    files_changed_seq: 0,
    held_by: null,
    held_since_ms: null,
    held_thread: null,
    held_seq: 0,
    handed_back_event_id: null,
    ask_event_id: 'ask',
    ask_thread: 'orchard',
    asked_at_ms: 0,
    ask_lapses_at_ms: 1000,
    ask_seq: 1,
  };

  expect(isAskStanding(control, nowMs)).toBe(expected);
});
