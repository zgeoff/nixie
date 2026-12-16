import type { RuleNames } from '../collect-rule-plan';

// This release's names as the import reads them: the assistant's operations, the ones a task can
// call, and v1's renamed and gone tools, with the given fields in place.
export function buildMockRuleNames(fields: Partial<RuleNames> = {}): RuleNames {
  return {
    operations: new Set(['time.now', 'tasks.list', 'tasks.message', 'tasks.send', 'reminders.set']),
    taskOperations: new Set(['time.now', 'tasks.send', 'reminders.set']),
    isToolMatch: (pattern, operation) =>
      new RegExp(
        `^${pattern
          .split('*')
          .map((part) => RegExp.escape(part))
          .join('.*')}$`,
        'u',
      ).test(operation),
    v1ToolNames: {
      'task.list': { kind: 'renamed', operation: 'tasks.list' },
      'task.message': { kind: 'renamed', operation: 'tasks.message' },
      'reminder.set': { kind: 'renamed', operation: 'reminders.set' },
      'task.report': {
        kind: 'gone',
        fix: "a task's final answer is its report, so remove the name",
      },
    },
    ...fields,
  };
}
