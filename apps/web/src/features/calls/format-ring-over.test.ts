import { expect, test } from 'bun:test';
import { formatRingOver } from './format-ring-over.ts';

test.each([
  {
    title: 'a call that nobody answered',
    asked: { state: 'ended', endedBy: 'missed', isHere: false, wasLive: false },
    text: 'The call went unanswered.',
  },
  {
    title: 'a call that you hung up here',
    asked: { state: 'ended', endedBy: 'you', isHere: true, wasLive: true },
    text: 'You hung up.',
  },
  {
    title: 'a call that you hung up in another browser before it connected',
    asked: { state: 'ended', endedBy: 'you', isHere: false, wasLive: false },
    text: 'You hung up.',
  },
  {
    title: 'a call answered here that never connected',
    asked: { state: 'ended', endedBy: 'you', isHere: true, wasLive: false },
    text: 'The call did not connect, and it has ended.',
  },
  {
    title: 'a call that you declined',
    asked: { state: 'ended', endedBy: 'declined', isHere: false, wasLive: false },
    text: 'The call was declined.',
  },
  { title: 'a call it does not know', asked: null, text: 'This call is no longer ringing.' },
] as const)('it says of $title: $text', (row) => {
  expect(formatRingOver(row.asked)).toBe(row.text);
});
