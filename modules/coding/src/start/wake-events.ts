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
  'waiting when the session needs input, idle when it becomes idle regardless of who sent the last input, ' +
  'gone when it can no longer be reached, progress, blocked and decision for the notes it sends, and ended. ' +
  'Watch ended to wake on the closing report. Otherwise it waits for your next turn. ' +
  'Answers to coding.message always wake you.';
