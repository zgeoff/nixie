import { parseLines } from './parse-lines.ts';
import { splitFirstWord } from './split-first-word.ts';
import type { RuleBody } from './types.ts';

// What the action is part of: anything of a type, such as tasks.run, or one thing by its type and its
// ID. null when a line holds an ID alone, because its type belongs to another feature.
export function parsePartOfLines(text: string): Pick<RuleBody, 'cause' | 'subjects'> | null {
  const lines = parseLines(text).map((line) => splitFirstWord(line));

  if (lines.some((line) => !line.first.includes('.'))) {
    return null;
  }

  const types = lines.filter((line) => line.rest === '');
  const things = lines.filter((line) => line.rest !== '');

  return {
    ...(types.length === 0 ? {} : { cause: types.map((line) => line.first) }),
    ...(things.length === 0
      ? {}
      : { subjects: things.map((line) => ({ type: line.first, id: line.rest })) }),
  };
}
