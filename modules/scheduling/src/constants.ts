export const schedulingEventKinds = {
  set: 'scheduling.set',
  cancelled: 'scheduling.cancelled',
  deferred: 'scheduling.deferred',
  failed: 'scheduling.failed',
  fired: 'scheduling.fired',
} as const;

export const timerSubjectType = 'scheduling.timer';
export const topicPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;
