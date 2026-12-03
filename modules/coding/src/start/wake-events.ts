import type { WakeEvent } from '../types';

export const wakeEvents: readonly WakeEvent[] = [
  'waiting',
  'idle',
  'ended',
  'gone',
  'progress',
  'blocked',
  'decision',
];

export const wakeEventsNote =
  'waiting when the session waits for input, idle when it stops working, gone when it can no ' +
  'longer be reached, progress, blocked and decision for the notes it sends, and ended. ' +
  'ended, and the answer to coding.message, always wake you.';
