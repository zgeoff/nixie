// The tools v1 named in a skill's covered-tools, each with the name this release gives the tool that
// does the same job. A v1 tool missing here has no counterpart yet.
export const V1_COVERED_TOOL_NAMES: ReadonlyMap<string, string> = new Map([
  ['memory.remember', 'memory_remember'],
  ['memory.recall', 'memory_recall'],
  ['memory.edit', 'memory_edit'],
  ['memory.retire', 'memory_retire'],
  ['memory.pin', 'memory_pin'],
  ['memory.unpin', 'memory_pin'],
  ['memory.retopic', 'memory_move_topic'],
  ['memory.list_unused', 'memory_list_unused'],
  ['notebook.write', 'notebook_write'],
  ['notebook.edit', 'notebook_edit'],
  ['notebook.read', 'notebook_read'],
  ['notebook.find', 'notebook_find'],
  ['notebook.link', 'notebook_link'],
  ['notebook.forget', 'notebook_forget'],
  ['reminder.set', 'reminders_set'],
  ['reminder.list', 'reminders_list'],
  ['reminders.list', 'reminders_list'],
  ['reminder.cancel', 'reminders_cancel'],
  ['reminder.snooze', 'reminders_reschedule'],
  ['reminder.update', 'reminders_reschedule'],
  ['task.start', 'tasks_create'],
  ['task.list', 'tasks_list'],
  ['tasks.list', 'tasks_list'],
  ['time.now', 'time_now'],
  ['proposal.list_pending', 'proposals_list'],
  ['proposal.withdraw', 'proposals_withdraw'],
  ['skill.read', 'skills_read'],
  ['skill_read', 'skills_read'],
]);

// v1 also matched a tool by the name its model saw, which this prefix starts.
export const V1_SDK_PREFIX = 'mcp__nixie__';
