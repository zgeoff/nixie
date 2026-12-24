import { applyTextEdit } from '@heynixie/text-edit';
import invariant from 'tiny-invariant';
import { MAX_FILE_BYTES } from '../definitions/constants.ts';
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

  // A character takes a byte or more, so this refuses only what the check of the folder would.
  const result = applyTextEdit(original, { body: edit.body, append: edit.append }, MAX_FILE_BYTES);

  if (result.kind === 'refused') {
    invariant(
      result.refusal.kind === 'too-long',
      'the operation takes a body or an addition alone',
    );

    return {
      kind: 'refused',
      problems: [
        `skills/${skill.name}/${path}: the file is past the ${String(MAX_FILE_BYTES)}-byte limit`,
      ],
    };
  }

  const edited = `${header}${result.text}`;

  return {
    kind: 'edited',
    files: Object.fromEntries(
      [...skill.files].map(([file, content]) => [file, file === path ? edited : content]),
    ),
  };
}
