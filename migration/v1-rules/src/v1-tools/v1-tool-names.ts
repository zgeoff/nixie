// v1's tools that v2 names another way, or doesn't have, each with what a rule names instead.
export type V1ToolNames = Readonly<
  Record<
    string,
    | {
        readonly kind: 'renamed';
        readonly operation: string;

        // The other v1 tools that change something and whose work the operation does too.
        readonly mergedWith?: readonly string[];
      }
    | { readonly kind: 'gone'; readonly fix: string; readonly successor?: string }
  >
>;

export const V1_TOOL_NAMES: V1ToolNames = {
  'reminder.set': { kind: 'renamed', operation: 'reminders.set' },
  'reminder.list': { kind: 'renamed', operation: 'reminders.list' },
  'reminder.cancel': { kind: 'renamed', operation: 'reminders.cancel' },
  'reminder.update': { kind: 'renamed', operation: 'reminders.edit' },
  'reminder.snooze': { kind: 'renamed', operation: 'reminders.snooze' },
  'reminder.skip': { kind: 'renamed', operation: 'reminders.skip' },
  'notebook.read_history': { kind: 'renamed', operation: 'notebook.versions' },
  'notebook.check': { kind: 'renamed', operation: 'notebook.list-broken-links' },
  'notebook.edit_checklist': { kind: 'renamed', operation: 'notebook.edit-checklist' },
  'notebook.unretire': { kind: 'renamed', operation: 'notebook.restore' },
  'task.start': { kind: 'renamed', operation: 'tasks.create', mergedWith: ['task.define'] },
  'task.list': { kind: 'renamed', operation: 'tasks.list' },
  'task.close': { kind: 'renamed', operation: 'tasks.stop', mergedWith: ['task.undefine'] },
  'task.message': { kind: 'renamed', operation: 'tasks.message' },
  'task.define': { kind: 'renamed', operation: 'tasks.create', mergedWith: ['task.start'] },
  'task.undefine': { kind: 'renamed', operation: 'tasks.stop', mergedWith: ['task.close'] },
  'task.list_definitions': { kind: 'renamed', operation: 'tasks.list' },
  'proposal.list_pending': { kind: 'renamed', operation: 'tasks.questions' },
  'proposal.withdraw': { kind: 'renamed', operation: 'kernel.withdraw' },
  'skill.read': { kind: 'renamed', operation: 'skills.read' },
  'skill.write': { kind: 'renamed', operation: 'skills.write' },
  'skill.edit': { kind: 'renamed', operation: 'skills.edit' },
  'skill.retire': { kind: 'renamed', operation: 'skills.retire' },
  'file.send': { kind: 'renamed', operation: 'code.send-file' },
  'log.read': { kind: 'renamed', operation: 'threads.read' },
  'log.read_image': { kind: 'renamed', operation: 'files.look' },
  'rule.list': { kind: 'renamed', operation: 'rules.list-standing' },
  'rule.propose_mandate': { kind: 'renamed', operation: 'rules.propose-mandate' },
  'place.list': { kind: 'renamed', operation: 'places.list' },
  'place.propose': { kind: 'renamed', operation: 'places.propose' },
  'contact.mark_known': { kind: 'renamed', operation: 'places.propose-contact' },
  'place.narrow': { kind: 'renamed', operation: 'places.block' },
  'mail.save_attachment': { kind: 'renamed', operation: 'mail.save-attachment' },
  'mail.wake_set': {
    kind: 'gone',
    fix: 'this release waits for a mail with threads.wait, which waits for anything else too, so name that',
    successor: 'threads.wait',
  },
  'mail.wake_list': {
    kind: 'gone',
    fix: 'this release lists every wait with threads.list-waits, so name that',
    successor: 'threads.list-waits',
  },
  'mail.wake_cancel': {
    kind: 'gone',
    fix: 'this release ends any wait with threads.stop-wait, so name that',
    successor: 'threads.stop-wait',
  },
  'task.list_runs': {
    kind: 'gone',
    fix: 'this release lists a task and its schedule with tasks.list, so name that',
    successor: 'tasks.list',
  },
  'task.report': {
    kind: 'gone',
    fix: "this release takes a task's final answer as its report, with no tool, so remove the name",
  },
  'skill.vendor': {
    kind: 'gone',
    fix: 'this release fetches no skills from outside, so remove the name',
  },
  'memory.unpin': {
    kind: 'gone',
    fix: 'this release unpins with memory.pin, so name memory.pin with the check { arg: isPinned, op: eq, value: false }',
    successor: 'memory.pin',
  },
  'memory.retopic': {
    kind: 'gone',
    fix: 'this release moves an item to another topic with memory.edit, so name that',
    successor: 'memory.edit',
  },
  'memory.set_fold': { kind: 'gone', fix: 'this release has no topic folds, so remove the name' },
  'memory.list_unused': {
    kind: 'gone',
    fix: 'this release has no list of unused items, so remove the name',
  },
};
