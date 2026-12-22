import type { SubjectRef } from '@heynixie/kernel';
import { renderCodeSpan } from '../mandate/render-code-span.ts';
import { renderRuleWords } from '../mandate/render-rule-words.ts';
import type { TaskRuleChange } from '../propose/collect-task-rule-changes.ts';

export interface TaskChangeReader {
  readonly task: SubjectRef;
  readonly zone: string;
}

// One change of a task's card in full: a rule it adds, or one of the user's rules before and after.
// The card already names the task, so its raw ID reads as this task.
export function renderTaskChange(change: TaskRuleChange, reader: TaskChangeReader): string {
  const task = reader.task;
  const zone = reader.zone;
  const name = renderCodeSpan(change.body.name);
  const after = renderRuleWords(change.body, zone);
  const before = change.rule?.body;

  const words =
    before === undefined || before === null
      ? `Add the rule ${name}: ${after}`
      : `Change your rule ${name} from: ${renderRuleWords(before, zone)} To: ${after}`;

  return words
    .replaceAll(`${task.type} ${task.id}`, 'this task')
    .replaceAll(`the task ${task.id}`, 'this task');
}
