// The tools v1 named in a skill's covered-tools, each with the name this release gives the tool that
// does the same job. A v1 tool missing here has no counterpart yet.
export const V1_COVERED_TOOL_NAMES: ReadonlyMap<string, string> = new Map([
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
  ['reminder.snooze', 'reminders_snooze'],
  ['reminder.skip', 'reminders_skip'],
  ['reminder.update', 'reminders_edit'],
  ['task.start', 'tasks_create'],
  ['task.list', 'tasks_list'],
  ['tasks.list', 'tasks_list'],
  ['time.now', 'time_now'],
  ['call.ring', 'calls_ring'],
  ['call.hang_up', 'calls_goodbye'],
  ['proposal.list_pending', 'proposals_list'],
  ['proposal.withdraw', 'proposals_withdraw'],
  ['skill.read', 'skills_read'],
  ['skill_read', 'skills_read'],
  ['skill.write', 'skills_write'],
  ['skill.edit', 'skills_edit'],
  ['skill.retire', 'skills_retire'],
  ['task.define', 'tasks_create'],
  ['task.list_definitions', 'tasks_list'],
  ['task.message', 'tasks_message'],
  ['task.close', 'tasks_stop'],
  ['task.undefine', 'tasks_stop'],
  ['memory.retopic', 'memory_edit'],
  ['notebook.edit_checklist', 'notebook_edit'],
  ['notebook.read_history', 'notebook_versions'],
  ['notebook.retire', 'notebook_retire'],
  ['log.read', 'log_read'],
  ['log.read_image', 'files_look'],
  ['file.send', 'files_send'],
  ['code.run', 'code_run'],
  ['rule.list', 'rules_list'],
  ['rule.propose_mandate', 'rules_propose_mandate'],
]);

// v1 also matched a tool by the name its model saw, which this prefix starts.
export const V1_SDK_PREFIX = 'mcp__nixie__';

// What v1 filled into a prompt, or named as a part of one, and this release has no more, each with why.
export const RETIRED_NAMES: ReadonlyMap<string, string> = new Map([
  [
    'skillCatalog',
    'the list of skills now reaches the model beside the prompt, so the import leaves it out',
  ],
  [
    'deferredTools',
    'the list of tools to load now reaches the model beside the prompt, so the import leaves it out',
  ],
  [
    'task.reportTargetSentence',
    'a report now always goes to the conversation, so the import leaves out the sentence that says where',
  ],
]);
