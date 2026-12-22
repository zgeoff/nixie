import type { SubjectRef } from '@heynixie/kernel';
import { renderCodeSpan } from '../mandate/render-code-span.ts';
import { renderPlainValue } from '../mandate/render-plain-value.ts';
import { renderRuleWords } from '../mandate/render-rule-words.ts';
import type { RuleWording } from '../mandate/render-rule-words.ts';
import type { TaskRuleChange } from '../propose/collect-task-rule-changes.ts';

export interface TaskChangeReader {
  readonly task: SubjectRef;
  readonly zone: string;
}

// One change of a task's card in full: a rule it adds, or one of the user's rules before and after.
// The card already names the task, so its raw ID reads as this task.
export function renderTaskChange(
  change: TaskRuleChange,
  reader: TaskChangeReader,
  wording: RuleWording = 'marked',
): string {
  const task = reader.task;
  const zone = reader.zone;

  const name =
    wording === 'marked' ? renderCodeSpan(change.body.name) : renderPlainValue(change.body.name);

  const after = renderRuleWords(change.body, zone, wording);
  const before = change.rule?.body;

  const words =
    before === undefined || before === null
      ? `Add the rule ${name}: ${after}`
      : `Change your rule ${name} from: ${renderRuleWords(before, zone, wording)} To: ${after}`;

  // Only plain wording quotes the ID itself. In marked wording, quotes around it are part of a value.
  const unquoted =
    wording === 'plain' ? words.replaceAll(`"${task.type} ${task.id}"`, 'this task') : words;

  return unquoted
    .replaceAll(`${task.type} ${task.id}`, 'this task')
    .replaceAll(`the task ${task.id}`, 'this task');
}
