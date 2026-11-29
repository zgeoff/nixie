import { expect, test } from 'bun:test';
import type { WaitWakeFacts } from './has-wait-wake';
import { hasWaitWake } from './has-wait-wake';

test.each<{ title: string; facts: WaitWakeFacts; expected: boolean }>([
  { title: 'no wait at all', facts: { listed: [], wokeSince: 0 }, expected: false },
  {
    title: 'a listed wait still open',
    facts: { listed: [{ state: 'open', wakes: false }], wokeSince: 0 },
    expected: false,
  },
  {
    title: 'a listed wait already answered',
    facts: { listed: [{ state: 'answered', wakes: true }], wokeSince: 0 },
    expected: true,
  },
  {
    title: 'a listed wait answered by an approval that wakes nothing',
    facts: { listed: [{ state: 'answered', wakes: false }], wokeSince: 0 },
    expected: false,
  },
  {
    title: 'a listed wait that its task released by its own withdrawal',
    facts: { listed: [{ state: 'released', wakes: false }], wokeSince: 0 },
    expected: false,
  },
  {
    title: 'a listed wait released by a withdrawal its task did not make',
    facts: { listed: [{ state: 'released', wakes: true }], wokeSince: 0 },
    expected: true,
  },
  {
    title: 'a listed wait answered beside one still open',
    facts: {
      listed: [
        { state: 'answered', wakes: true },
        { state: 'open', wakes: false },
      ],
      wokeSince: 0,
    },
    expected: true,
  },
  {
    title: 'an earlier wait closed by a waking record while the step ran',
    facts: { listed: [], wokeSince: 1 },
    expected: true,
  },
])('it wakes the task for $title: $expected', (row) => {
  expect(hasWaitWake(row.facts)).toBe(row.expected);
});
