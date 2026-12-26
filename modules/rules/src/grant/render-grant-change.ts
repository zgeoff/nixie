import type { SubjectRef } from '@heynixie/kernel';
import { renderCodeSpan } from '../mandate/render-code-span.ts';
import { renderPlainValue } from '../mandate/render-plain-value.ts';
import { renderRuleWords } from '../mandate/render-rule-words.ts';
import type { RuleWording } from '../mandate/render-rule-words.ts';
import type { GrantChange } from '../propose/collect-grant-changes.ts';
import type { UseNames } from '../types.ts';
import { toSubjectNoun } from './to-subject-noun.ts';

export interface GrantChangeReader {
  readonly subject: SubjectRef;
  readonly zone: string;
  readonly names: UseNames;
}

// One change of a grant's card in full: a rule it adds, or one of the user's rules before and after.
// The card already names the subject, so its raw ID reads as this task, or this and whatever noun its
// type ends in.
export function renderGrantChange(
  change: GrantChange,
  reader: GrantChangeReader,
  wording: RuleWording = 'marked',
): string {
  const subject = reader.subject;
  const noun = toSubjectNoun(subject.type);
  const zone = reader.zone;

  const name =
    wording === 'marked' ? renderCodeSpan(change.body.name) : renderPlainValue(change.body.name);

  const after = renderRuleWords(change.body, zone, wording, reader.names);
  const before = change.rule?.body;

  const words =
    before === undefined || before === null
      ? `Add the rule ${name}: ${after}`
      : `Change your rule ${name} from: ${renderRuleWords(before, zone, wording, reader.names)} To: ${after}`;

  // Only plain wording quotes the ID itself. In marked wording, quotes around it are part of a value.
  const unquoted =
    wording === 'plain'
      ? words.replaceAll(`"${subject.type} ${subject.id}"`, `this ${noun}`)
      : words;

  // Another subject's ID can start with this one's, so what follows must end the ID.
  const named = new RegExp(
    `(?:${RegExp.escape(subject.type)}|the ${noun}) ${RegExp.escape(subject.id)}(?![\\w-]|[./:@]\\w)`,
    'gu',
  );

  return unquoted.replaceAll(named, `this ${noun}`);
}
