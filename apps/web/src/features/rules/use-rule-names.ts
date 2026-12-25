import { useActors } from '../../system/actors/use-actors.ts';
import type { SubjectRef } from '../../system/modules/types.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { parseRuleSentence } from '../../system/questions/parse-rule-sentence.ts';
import { pickSubjectNamer } from '../../system/subjects/pick-subject-namer.ts';
import { useSubjectNames } from '../../system/subjects/use-subject-names.ts';

// The name of each actor and of each thing, such as a task, that a rule in words holds by its ID.
export function useRuleNames(words: string): ReadonlyMap<string, string> {
  const actors = useActors();
  const modules = useWebModules();

  const held = collectHeldSubjects(words).filter(
    (entry) => pickSubjectNamer(modules, entry.subject) !== null,
  );

  const names = useSubjectNames(held.map((entry) => entry.subject));

  return new Map([
    ...actors.labels,
    ...held.map((entry, index) => [entry.value, names[index] ?? entry.value] as const),
  ]);
}

interface HeldSubject {
  // the value as the words hold it: the type, a space and the ID
  readonly value: string;
  readonly subject: SubjectRef;
}

function collectHeldSubjects(words: string): HeldSubject[] {
  return parseRuleSentence(words).flatMap((part) => {
    const space = part.text.indexOf(' ');

    return part.kind === 'code' && space > 0
      ? [
          {
            value: part.text,
            subject: { type: part.text.slice(0, space), id: part.text.slice(space + 1) },
          },
        ]
      : [];
  });
}
