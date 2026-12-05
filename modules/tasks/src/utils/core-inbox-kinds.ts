// the kinds whose records can be in a task's inbox, beside those that a feature adds
export const coreInboxKinds: ReadonlySet<string> = new Set([
  'owner_message',
  'timer.fired',
  'action.outcome',
  'task.wake',
  'task_message',
  'trigger.fired',
  'trigger.mail_woke',
  'task.limit_notice',
  'recovery.notice',
  'policy.action_answered',
  'proposals.settled',
  'proposals.deferred',
  'proposals.returned',
]);
