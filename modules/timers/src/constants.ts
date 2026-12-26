export const timerEventKinds = {
  set: 'timers.set',
  cancelled: 'timers.cancelled',
  deferred: 'timers.deferred',
  failed: 'timers.failed',
  fired: 'timers.fired',
} as const;

export const repeatEventKinds = {
  set: 'timers.repeat-set',
  armed: 'timers.repeat-armed',
  ended: 'timers.repeat-ended',
} as const;

// A time that comes later than this after it was due came late.
export const LATE_MS = 60_000;
export const repeatSubjectType = 'timers.repeat';
export const timerSubjectType = 'timers.timer';
export const topicPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;
