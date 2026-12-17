import type { EditInput } from '../schema/constants.ts';
import type { Skill } from '../types.ts';

export type EditedFiles =
  | { readonly kind: 'edited'; readonly files: Readonly<Record<string, string>> }
  | { readonly kind: 'refused'; readonly problems: readonly string[] };

// v1's edit of one file: body replaces the text, append adds to its end. With no path the edit
// works on the instructions, and the frontmatter stays as it was.
export function buildEditedFiles(skill: Skill, edit: EditInput): EditedFiles {
  const path = edit.path ?? 'SKILL.md';
  const text = skill.files.get(path);

  if (text === undefined) {
    return {
      kind: 'refused',
      problems: [`No file at ${path}. Use skills_read to list the files.`],
    };
  }

  const original = edit.path === undefined ? skill.body : text;
  const prefix = text.slice(0, text.length - original.length);
  const header = prefix === '' || prefix.endsWith('\n') ? prefix : `${prefix}\n`;
  const edited = `${header}${edit.body ?? original}${edit.append ?? ''}`;

  return {
    kind: 'edited',
    files: Object.fromEntries(
      [...skill.files].map(([file, content]) => [file, file === path ? edited : content]),
    ),
  };
}
