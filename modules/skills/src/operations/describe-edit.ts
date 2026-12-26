import { normalize } from 'node:path/posix';
import type { Description } from '@heynixie/kernel';
import type { EditInput } from '../schema/constants.ts';
import type { SkillLayer } from '../types.ts';

export interface EditedText {
  // the text that the edit works on
  readonly text: string;
  readonly layer: SkillLayer;
}

// The card of an edit says what happens to the text, so new text that replaces everything never reads
// like text that goes at the end. current is null for a skill or a file that isn't there.
export function describeEdit(input: EditInput, current: EditedText | null): Description {
  const target =
    input.path === undefined
      ? `the instructions of the skill ${input.name}`
      : `${normalize(input.path)} in the skill ${input.name}`;

  return {
    sentence: buildSentence(input, target),
    fields: [
      ...listChangeFields(input),
      ...(input.append === undefined
        ? []
        : [
            {
              label: 'Text to add',
              value: input.append,
              edit: { path: ['append'], kind: 'text' as const },
            },
          ]),
      ...listBodyFields(input, current),
      ...(current?.layer === 'yours'
        ? [
            {
              label: 'Your skill',
              value: "It stays as you wrote it, behind the assistant's.",
            },
          ]
        : []),
    ],
    basis: input.version,
  };
}

function buildSentence(input: EditInput, target: string): string {
  const count = input.changes?.length ?? 0;

  if (input.body !== undefined) {
    return `Replace all the text of ${target}`;
  }

  if (count === 0) {
    return `Add to the end of ${target}`;
  }

  const replaces = `Replace ${String(count)} ${count === 1 ? 'passage' : 'passages'} in ${target}`;

  return input.append === undefined ? replaces : `${replaces}, and add to its end`;
}

function listChangeFields(input: EditInput): Description['fields'] {
  const changes = input.changes ?? [];

  // The assistant hears of a box that you changed by its label alone.
  const toPassage = (index: number) => (changes.length > 1 ? ` (passage ${index + 1})` : '');

  return changes.flatMap((change, index) => [
    {
      label: `${change.all === true ? 'Find every' : 'Find'}${toPassage(index)}`,
      value: change.find,
    },
    {
      label: `Replace it with${toPassage(index)}`,
      value: change.replace,
      edit: { path: ['changes', index, 'replace'], kind: 'text' as const },
    },
  ]);
}

function listBodyFields(input: EditInput, current: EditedText | null): Description['fields'] {
  if (input.body === undefined) {
    return [];
  }

  return [
    { label: 'New text', value: input.body, edit: { path: ['body'], kind: 'text' as const } },
    ...(current === null ? [] : [{ label: 'Text it replaces', value: current.text }]),
  ];
}
