import { expect, test } from 'bun:test';
import type { WaitWakeFacts } from './has-wait-wake';
import { hasWaitWake } from './has-wait-wake';

test.each<{ title: string; facts: WaitWakeFacts; expected: boolean }>([
  {
    title: 'no wait at all',
    facts: { listed: [], closedSince: [], hasOpenWait: false },
    expected: false,
  },
  {
    title: 'a listed wait still open',
    facts: { listed: [{ state: 'open', wakes: false }], closedSince: [], hasOpenWait: false },
    expected: false,
  },
  {
    title: 'a listed wait already answered',
    facts: { listed: [{ state: 'answered', wakes: true }], closedSince: [], hasOpenWait: false },
    expected: true,
  },
  {
    title: 'a listed wait answered by an approval that wakes nothing',
    facts: { listed: [{ state: 'answered', wakes: false }], closedSince: [], hasOpenWait: false },
    expected: false,
  },
  {
    title: 'a listed wait released beside one still open',
    facts: {
      listed: [
        { state: 'released', wakes: true },
        { state: 'open', wakes: false },
      ],
      closedSince: [],
      hasOpenWait: false,
    },
    expected: false,
  },
  {
    title: 'a listed wait answered beside one still open',
    facts: {
      listed: [
        { state: 'answered', wakes: true },
        { state: 'open', wakes: false },
      ],
      closedSince: [],
      hasOpenWait: false,
    },
    expected: true,
  },
  {
    title: 'an earlier wait released while the step ran, and no wait left open',
    facts: { listed: [], closedSince: [{ state: 'released' }], hasOpenWait: false },
    expected: true,
  },
  {
    title: 'an earlier wait released while the step ran, and a reply wait still open',
    facts: { listed: [], closedSince: [{ state: 'released' }], hasOpenWait: true },
    expected: false,
  },
  {
    title: 'an earlier wait answered while the step ran, and a reply wait still open',
    facts: { listed: [], closedSince: [{ state: 'answered' }], hasOpenWait: true },
    expected: true,
  },
])('it wakes the task for $title: $expected', (row) => {
  expect(hasWaitWake(row.facts)).toBe(row.expected);
});
