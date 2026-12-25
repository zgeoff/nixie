import type { SubjectRef } from '../../system/modules/types.ts';
import { formatSubject } from '../../system/subjects/format-subject.ts';

export interface NamedSubject {
  readonly subject: SubjectRef;

  // the name as the page looked it up, or the type and the ID when it found none
  readonly name: string;
}

// The name of a rule as a page shows it. nixie names a task's own rule by the task's ID, as in "tools
// of the task 7f3a", so the task's name takes the place of the ID here. A name of yours stays.
export function formatRuleName(ruleName: string, subjects: readonly NamedSubject[]): string {
  return subjects
    .filter((entry) => entry.name !== formatSubject(entry.subject))
    .reduce((text, entry) => {
      const type = entry.subject.type;
      const noun = type.slice(type.indexOf('.') + 1).replaceAll('-', ' ');

      return text.replace(`the ${noun} ${entry.subject.id}`, () => entry.name);
    }, ruleName);
}
