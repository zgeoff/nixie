import { expect, test } from 'bun:test';
import { formatCallStatus } from './format-call-status.ts';

test.each([
  { phase: 'asking', isUnstable: false, isMissed: false, text: 'Waiting for the microphone' },
  { phase: 'connecting', isUnstable: false, isMissed: false, text: 'Connecting' },
  { phase: 'reconnecting', isUnstable: false, isMissed: false, text: 'Reconnecting' },
  { phase: 'live', isUnstable: false, isMissed: false, text: 'Connected' },
  { phase: 'live', isUnstable: true, isMissed: false, text: 'Connection unstable' },
  { phase: 'live', isUnstable: true, isMissed: true, text: 'Missed that · please repeat' },
  { phase: 'ending', isUnstable: false, isMissed: false, text: 'Hanging up' },
  { phase: 'ended', isUnstable: false, isMissed: false, text: 'Call ended' },
  { phase: 'refused', isUnstable: false, isMissed: false, text: 'The call did not start' },
] as const)('it words $phase as "$text"', (row) => {
  expect(formatCallStatus(row)).toBe(row.text);
});
