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
  'notebook.read_history': { kind: 'renamed', operation: 'notebook.versions' },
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
  'image.draw': { kind: 'renamed', operation: 'images.draw' },
  'image.forget': { kind: 'renamed', operation: 'images.forget' },
  'image.import': { kind: 'renamed', operation: 'images.import' },
  'image.list': { kind: 'renamed', operation: 'images.list' },
  'image.name': { kind: 'renamed', operation: 'images.name' },
  'image.pin': { kind: 'renamed', operation: 'images.pin' },
  'image.read': { kind: 'renamed', operation: 'images.read' },
  'image.unpin': { kind: 'renamed', operation: 'images.unpin' },
  'log.read_image': { kind: 'renamed', operation: 'files.look' },
  'rule.list': { kind: 'renamed', operation: 'rules.list-standing' },
  'rule.propose_mandate': { kind: 'renamed', operation: 'rules.propose-mandate' },
  'task.list_runs': {
    kind: 'gone',
    fix: 'this release lists a task and its schedule with tasks.list, so name that',
  },
  'task.report': {
    kind: 'gone',
    fix: "this release takes a task's final answer as its report, with no tool, so remove the name",
  },
  'skill.vendor': {
    kind: 'gone',
    fix: 'this release fetches no skills from outside, so remove the name',
  },
  'reminder.update': {
    kind: 'gone',
    fix: 'this release moves a reminder with reminders.reschedule, so name that',
    successor: 'reminders.reschedule',
  },
  'reminder.snooze': {
    kind: 'gone',
    fix: 'this release moves a reminder with reminders.reschedule, so name that',
    successor: 'reminders.reschedule',
  },
  'reminder.skip': {
    kind: 'gone',
    fix: 'this release has no skip; reminders.reschedule moves a reminder, so name that or remove the name',
    successor: 'reminders.reschedule',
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
  'notebook.check': { kind: 'gone', fix: 'this release has no link check, so remove the name' },
  'notebook.edit_checklist': {
    kind: 'gone',
    fix: 'this release has no checklists and changes a note with notebook.edit, so name that',
    successor: 'notebook.edit',
  },
  'notebook.unlink': { kind: 'gone', fix: 'this release has no unlink, so remove the name' },
  'notebook.walk': { kind: 'gone', fix: 'this release has no link walk, so remove the name' },
};
