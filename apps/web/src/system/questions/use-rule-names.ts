import { useWebModules } from '../modules/use-web-modules.ts';
import { formatSubject } from '../subjects/format-subject.ts';
import { pickSubjectNamer } from '../subjects/pick-subject-namer.ts';
import { useSubjectNames } from '../subjects/use-subject-names.ts';
import type { RuleNameFields } from './collect-rule-subjects.ts';
import { collectRuleSubjects } from './collect-rule-subjects.ts';

// The name of each thing, such as a thread or a note, that a rule in words holds by its ID. A thing
// that nothing names is left out, so it keeps its ID.
export function useRuleNames(words: string, rule?: RuleNameFields): ReadonlyMap<string, string> {
  const modules = useWebModules();

  const held = collectRuleSubjects(words, rule).filter(
    (entry) => pickSubjectNamer(modules, entry.subject) !== null,
  );

  const names = useSubjectNames(held.map((entry) => entry.subject));

  return new Map(
    held.flatMap((entry, index) => {
      const name = names[index];

      return name === undefined || name === formatSubject(entry.subject)
        ? []
        : [[entry.value, name] as const];
    }),
  );
}
