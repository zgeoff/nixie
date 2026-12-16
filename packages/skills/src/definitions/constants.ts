export const MANIFEST_PATH = 'nixie.yaml';
export const SKILLS_LOCK_PATH = 'skills/skills.lock.json';

// v1 refused a file past 1 MiB, and a folder past 10 MiB in all.
export const MAX_FILE_BYTES = 1024 * 1024;
export const MAX_TOTAL_BYTES = 10 * 1024 * 1024;

// The tools v1 named in a skill's covered-tools, each with the name this release gives the tool that
// does the same job. A v1 tool missing here has no counterpart yet.
export const V1_TOOL_NAMES: ReadonlyMap<string, string> = new Map([
  ['memory.remember', 'memory_remember'],
  ['memory.recall', 'memory_recall'],
  ['memory.edit', 'memory_edit'],
  ['memory.retire', 'memory_retire'],
  ['memory.pin', 'memory_pin'],
  ['memory.unpin', 'memory_pin'],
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
  ['task.start', 'tasks_start'],
  ['task.list', 'tasks_list'],
  ['tasks.list', 'tasks_list'],
  ['time.now', 'time_now'],
  ['skill.read', 'skills_read'],
  ['skill_read', 'skills_read'],
]);

// v1 also matched a tool by the name its model saw, which this prefix starts.
export const V1_SDK_PREFIX = 'mcp__nixie__';
