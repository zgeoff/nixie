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
  'moment.keep': { kind: 'renamed', operation: 'moments.keep' },
  'moment.edit': { kind: 'renamed', operation: 'moments.edit' },
  'moment.link': { kind: 'renamed', operation: 'moments.link' },
  'moment.retire': { kind: 'renamed', operation: 'moments.retire' },
  'moment.find': { kind: 'renamed', operation: 'moments.find' },
  'moment.read': { kind: 'renamed', operation: 'moments.read' },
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
  'audio.listen': { kind: 'renamed', operation: 'recordings.ask' },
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
  'place.list': { kind: 'renamed', operation: 'places.list' },
  'place.propose': {
    kind: 'renamed',
    operation: 'places.propose',
    mergedWith: ['contact.mark_known'],
  },
  'contact.mark_known': {
    kind: 'renamed',
    operation: 'places.propose',
    mergedWith: ['place.propose'],
  },
  'place.narrow': { kind: 'renamed', operation: 'places.block' },
  'phone.send': { kind: 'renamed', operation: 'texts.send' },
  'phone.list': { kind: 'renamed', operation: 'texts.list' },
  'phone.read': { kind: 'renamed', operation: 'texts.read' },
  'phone.forget': { kind: 'renamed', operation: 'texts.forget' },
  'phone.wake_set': {
    kind: 'gone',
    fix: 'this release waits for a text with threads.wait, which waits for anything else too, so name that',
    successor: 'threads.wait',
  },
  'phone.wake_list': {
    kind: 'gone',
    fix: 'this release lists every wait with threads.list-waits, so name that',
    successor: 'threads.list-waits',
  },
  'phone.wake_cancel': {
    kind: 'gone',
    fix: 'this release ends any wait with threads.stop-wait, so name that',
    successor: 'threads.stop-wait',
  },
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
  'memory.unpin': {
    kind: 'gone',
    fix: 'this release unpins with memory.pin, so name memory.pin with the check { arg: isPinned, op: eq, value: false }',
    successor: 'memory.pin',
  },
  'memory.retopic': { kind: 'renamed', operation: 'memory.move-topic' },
  'memory.set_fold': { kind: 'gone', fix: 'this release has no topic folds, so remove the name' },
  'memory.list_unused': { kind: 'renamed', operation: 'memory.list-unused' },
};
