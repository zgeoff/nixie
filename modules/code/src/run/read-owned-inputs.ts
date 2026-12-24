import type { ActionOrigin, SubjectRef, WiredRead } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { SKILLS_DIRECTORY, WORK_DIRECTORY } from '../constants.ts';
import type { CodeRunFileInput, CodeRunInput } from '../inputs/code-run-input.ts';
import type { CodeFile, CodeInputPorts, CodeText } from '../types.ts';

// The inputs of a program that other features own: its notes, its pages and its skills.
export type OwnedInputs =
  | {
      readonly kind: 'read';

      // each at its path in the guest
      readonly files: readonly CodeFile[];
      readonly subjects: readonly SubjectRef[];
      readonly isPrivate: boolean;
    }
  | { readonly kind: 'refused'; readonly message: string };

// Reads them in one transaction, through the port of the feature that owns each, which decides
// whether the action may read it.
export async function readOwnedInputs(
  ports: CodeInputPorts,
  wired: WiredRead,
  action: ActionOrigin,
  input: Pick<CodeRunInput, 'files' | 'skills'>,
): Promise<OwnedInputs> {
  const encoder = new TextEncoder();

  const files: CodeFile[] = [];
  const subjects: SubjectRef[] = [];
  let isPrivate = false;

  for (const entry of input.files ?? []) {
    const read = await readText(ports, wired, action, entry);

    if (read === null) {
      continue;
    }

    if ('message' in read) {
      return { kind: 'refused', message: read.message };
    }

    files.push({ path: `${WORK_DIRECTORY}/${entry.path}`, content: encoder.encode(read.text) });
    subjects.push(read.subject);

    isPrivate ||= read.isPrivate;
  }

  for (const name of input.skills ?? []) {
    invariant(ports.readSkill !== undefined, 'the input names a skill only with a port for it');

    const skill = await ports.readSkill(wired, action, name);

    if (skill === null) {
      return { kind: 'refused', message: `No skill ${name} is on your skill list.` };
    }

    for (const [path, text] of skill.files) {
      invariant(isInFolder(path), `a file of the skill ${name} has a path outside its folder`);

      files.push({
        path: `${SKILLS_DIRECTORY}/${name}/${path}`,
        content: encoder.encode(text),
      });
    }

    if (skill.subject !== null) {
      subjects.push(skill.subject);
    }
  }

  return { kind: 'read', files, subjects, isPrivate };
}

// The text of a note or a page, why there is none, or null for an entry that names a file.
async function readText(
  ports: CodeInputPorts,
  wired: WiredRead,
  action: ActionOrigin,
  entry: CodeRunFileInput,
): Promise<CodeText | { readonly message: string } | null> {
  if (entry.noteID !== undefined) {
    invariant(ports.readNote !== undefined, 'the input names a note only with a port for it');

    const note = await ports.readNote.read(wired, action, entry.noteID);

    if (note === 'not-allowed') {
      return {
        message: `You may not read notes, so ${entry.path} can't be one. Leave it out.`,
      };
    }

    return (
      note ?? {
        message: `No note you can read has the ID given for ${entry.path}. It may have been forgotten.`,
      }
    );
  }

  if (entry.pageID !== undefined) {
    invariant(ports.readPage !== undefined, 'the input names a page only with a port for it');

    const page = await ports.readPage.read(wired, action, entry.pageID);

    if (page === 'not-allowed') {
      return {
        message: `You may not read web pages, so ${entry.path} can't be one. Leave it out.`,
      };
    }

    return (
      page ?? {
        message: `No page stored for you has the ID given for ${entry.path}. Fetch the page again.`,
      }
    );
  }

  return null;
}

function isInFolder(path: string): boolean {
  return path.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..');
}
