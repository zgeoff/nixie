import { parseLines } from './parse-lines.ts';
import { splitFirstWord } from './split-first-word.ts';
import type { RuleInput } from './types.ts';

export function parsePartOfLines(text: string): Pick<RuleInput, 'cause' | 'subjects'> | null {
  const cause: string[] = [];
  const subjects: NonNullable<RuleInput['subjects']>[number][] = [];

  for (const line of parseLines(text).map((written) => splitFirstWord(written))) {
    const hasType = line.first.includes('.');

    if (hasType && line.rest === '') {
      cause.push(line.first);
    } else if (hasType) {
      subjects.push({ type: line.first, id: line.rest });
    } else {
      return null;
    }
  }

  return {
    ...(cause.length === 0 ? {} : { cause }),
    ...(subjects.length === 0 ? {} : { subjects }),
  };
}
