import { useSubjectNames } from '../../system/subjects/use-subject-names.ts';
import { formatRuleName } from './format-rule-name.ts';
import type { ListedRule } from './types.ts';

// The name of a rule with the name of each task it is about, or null for a rule that would not open.
export function useRuleName(rule: ListedRule): string | null {
  const subjects = rule.body?.subjects ?? [];
  const names = useSubjectNames(subjects);

  return rule.body === null
    ? null
    : formatRuleName(
        rule.body.name,
        subjects.map((subject, index) => ({ subject, name: names[index] ?? '' })),
      );
}
