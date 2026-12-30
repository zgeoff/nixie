import { parseLines } from './parse-lines.ts';
import { splitFirstWord } from './split-first-word.ts';
import type { RuleInput } from './types.ts';

// What the action is part of: anything of a type, such as threads.thread, or one thing by its ID, with its
// type before it unless it is the bare type. null for a line that says no type, when none is implied.
export function parsePartOfLines(
  text: string,
  bareType: string | null,
): Pick<RuleInput, 'cause' | 'subjects'> | null {
  const cause: string[] = [];
  const subjects: NonNullable<RuleInput['subjects']>[number][] = [];

  for (const line of parseLines(text).map((written) => splitFirstWord(written))) {
    const hasType = line.first.includes('.');

    if (hasType && line.rest === '') {
      cause.push(line.first);
    } else if (hasType) {
      subjects.push({ type: line.first, id: line.rest });
    } else if (bareType !== null && line.rest === '') {
      subjects.push({ type: bareType, id: line.first });
    } else {
      return null;
    }
  }

  return {
    ...(cause.length === 0 ? {} : { cause }),
    ...(subjects.length === 0 ? {} : { subjects }),
  };
}
