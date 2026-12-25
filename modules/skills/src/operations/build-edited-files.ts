import { applyTextEdit } from '@heynixie/text-edit';
import invariant from 'tiny-invariant';
import { MAX_FILE_BYTES } from '../definitions/constants.ts';
import type { EditInput, EditRefusal } from '../schema/constants.ts';
import type { Skill, SkillFile } from '../types.ts';
import { collectUnseenProblems } from './collect-unseen-problems.ts';

export type EditedFiles =
  | { readonly kind: 'edited'; readonly files: readonly SkillFile[] }
  | { readonly kind: 'refused'; readonly refusal: EditRefusal };

// The edit of one file. With no path it works on the instructions, and the frontmatter stays as it was.
export function buildEditedFiles(skill: Skill, edit: EditInput): EditedFiles {
  const path = edit.path ?? 'SKILL.md';
  const text = skill.files.get(path);

  if (text === undefined) {
    return {
      kind: 'refused',
      refusal: {
        kind: 'refused',
        problems: [`No file at ${path}. Read the skill to see its files.`],
      },
    };
  }

  const unseen = collectUnseenProblems(edit);

  if (unseen.length > 0) {
    return { kind: 'refused', refusal: { kind: 'refused', problems: [...unseen] } };
  }

  const original = edit.path === undefined ? skill.body : text;
  const prefix = text.slice(0, text.length - original.length);
  const header = prefix === '' || prefix.endsWith('\n') ? prefix : `${prefix}\n`;

  // 50 changes that each double a text would fill the memory, so an edit with changes has a limit here.
  // The check of the whole skill refuses any other file that is too long, with every other problem.
  const limit = edit.changes === undefined ? Number.POSITIVE_INFINITY : MAX_FILE_BYTES;

  const result = applyTextEdit(
    original,
    { body: edit.body, changes: edit.changes, append: edit.append },
    limit,
  );

  if (result.kind === 'refused') {
    const refusal = result.refusal;

    invariant(refusal.kind !== 'body-and-changes', 'the input of the operation refuses both');

    return { kind: 'refused', refusal };
  }

  const edited = `${header}${result.text}`;

  return {
    kind: 'edited',
    files: [...skill.files].map(([file, content]) => ({
      path: file,
      text: file === path ? edited : content,
    })),
  };
}
