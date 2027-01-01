import { formatSubject } from '../../system/subjects/format-subject.ts';
import { useSubjectNames } from '../../system/subjects/use-subject-names.ts';
import { formatRuleName } from './format-rule-name.ts';
import type { ListedRule } from './types.ts';

// The name of a rule with the name of each task it is about, or null for a rule that would not open.
export function useRuleName(rule: ListedRule): string | null {
  return useNamedRules([rule])[0]?.name ?? null;
}

// Resolve a subject once even if several rules use it. Search and display use the same names.
export function useNamedRules(rules: readonly ListedRule[]) {
  const subjects = rules.flatMap((rule) => rule.body?.subjects ?? []);
  const unique = [...new Map(subjects.map((item) => [formatSubject(item), item])).values()];
  const names = useSubjectNames(unique);

  const labels = new Map(unique.map((item, index) => [formatSubject(item), names[index]]));

  return rules.map((rule) => {
    const body = rule.body;

    const refs = (body?.subjects ?? []).map((subject) => {
      const key = formatSubject(subject);

      return { subject, name: labels.get(key) ?? key };
    });

    return { rule, name: body === null ? null : formatRuleName(body.name, refs) };
  });
}
