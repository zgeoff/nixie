import { parseLines } from './parse-lines.ts';
import { splitFirstWord } from './split-first-word.ts';
import type { RuleBody } from './types.ts';

// What the action is part of: anything of a type, such as tasks.run, or one thing by its type and its
// ID. An ID alone is a task's.
export function parsePartOfLines(text: string): Pick<RuleBody, 'cause' | 'subjects'> {
  const lines = parseLines(text).map((line) => splitFirstWord(line));
  const types = lines.filter((line) => line.rest === '' && line.first.includes('.'));

  const things = lines
    .filter((line) => !types.includes(line))
    .map((line) =>
      line.rest === ''
        ? { type: 'tasks.task', id: line.first }
        : { type: line.first, id: line.rest },
    );

  return {
    ...(types.length === 0 ? {} : { cause: types.map((line) => line.first) }),
    ...(things.length === 0 ? {} : { subjects: things }),
  };
}
