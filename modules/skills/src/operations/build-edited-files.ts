import { applyTextEdit } from '@heynixie/text-edit';
import invariant from 'tiny-invariant';
import type { EditInput } from '../schema/constants.ts';
import type { Skill } from '../types.ts';

export type EditedFiles =
  | { readonly kind: 'edited'; readonly files: Readonly<Record<string, string>> }
  | { readonly kind: 'refused'; readonly problems: readonly string[] };

// The edit of one file: body replaces the text, append adds to its end. With no path the edit works
// on the instructions, and the frontmatter stays as it was.
export function buildEditedFiles(skill: Skill, edit: EditInput): EditedFiles {
  const path = edit.path ?? 'SKILL.md';
  const text = skill.files.get(path);

  if (text === undefined) {
    return {
      kind: 'refused',
      problems: [`No file at ${path}. Read the skill to see its files.`],
    };
  }

  const original = edit.path === undefined ? skill.body : text;
  const prefix = text.slice(0, text.length - original.length);
  const header = prefix === '' || prefix.endsWith('\n') ? prefix : `${prefix}\n`;

  // The check of the whole skill refuses a file that is too long, with every other problem it finds.
  const result = applyTextEdit(
    original,
    { body: edit.body, append: edit.append },
    Number.POSITIVE_INFINITY,
  );

  invariant(result.kind === 'edited', 'the operation takes a body or an addition alone');

  const edited = `${header}${result.text}`;

  return {
    kind: 'edited',
    files: Object.fromEntries(
      [...skill.files].map(([file, content]) => [file, file === path ? edited : content]),
    ),
  };
}
