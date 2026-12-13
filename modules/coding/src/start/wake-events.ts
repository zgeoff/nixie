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
  'waiting when the session needs input, idle when it changes to idle after a turn by anyone, ' +
  'gone when it can no longer be reached, progress, blocked and decision for the notes it sends, and ended. ' +
  'The session ending and answers to coding.message always wake you.';
