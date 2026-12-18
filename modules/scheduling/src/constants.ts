export const schedulingEventKinds = {
  set: 'scheduling.set',
  cancelled: 'scheduling.cancelled',
  deferred: 'scheduling.deferred',
  failed: 'scheduling.failed',
  fired: 'scheduling.fired',
} as const;

export const repeatEventKinds = {
  set: 'scheduling.repeat-set',
  armed: 'scheduling.repeat-armed',
  ended: 'scheduling.repeat-ended',
} as const;

export const repeatSubjectType = 'scheduling.repeat';
export const timerSubjectType = 'scheduling.timer';
export const topicPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;
