import { normalize } from 'node:path/posix';
import { defaultSizeLimits } from '@heynixie/definitions';
import { applyChanges } from '@heynixie/tools/definition';
import type { BodyChange } from '@heynixie/tools/definition';
import { match } from 'ts-pattern';
import type { SkillFile } from '../types';
import { toSkillBody } from './to-skill-body';

interface FileEdit {
  readonly path?: string;
  readonly body?: string;
  readonly changes?: readonly BodyChange[];
  readonly append?: string;
}

type EditedFiles =
  | { readonly status: 'error'; readonly message: string }
  | { readonly status: 'edited'; readonly files: readonly SkillFile[] };

export function buildEditedFiles(files: ReadonlyMap<string, string>, edit: FileEdit): EditedFiles {
  const path = normalize(edit.path ?? 'SKILL.md');
  const text = files.get(path);

  if (text === undefined) {
    return { status: 'error', message: `No file at ${path}. Use skill.read to list the files.` };
  }

  const patches = edit.changes !== undefined || edit.append !== undefined;

  if (edit.body === undefined && !patches) {
    return { status: 'error', message: 'Give body, changes or append to edit the file.' };
  }

  if (edit.body !== undefined && patches) {
    return { status: 'error', message: 'Give body on its own, without changes or append.' };
  }

  const original = edit.path === undefined ? toSkillBody(files) : text;
  const prefix = text.slice(0, text.length - original.length);

  const result = applyChanges(
    edit.body ?? original,
    edit.changes ?? [],
    defaultSizeLimits.maxFileBytes,
  );

  return match(result)
    .returnType<EditedFiles>()
    .with({ kind: 'no_match' }, (failure) => ({
      status: 'error',
      message: `Change ${String(failure.index)} matched nothing in ${path}. Read the file again with skill.read.`,
    }))
    .with({ kind: 'many_matches' }, (failure) => ({
      status: 'error',
      message: `Change ${String(failure.index)} matched ${String(failure.count)} times in ${path}. Add context to find or set all.`,
    }))
    .with({ kind: 'too_long' }, () => ({
      status: 'error',
      message: `The changes would exceed the 1 MiB limit for ${path}. Make a smaller replacement.`,
    }))
    .with({ kind: 'applied' }, (applied) => {
      const header = prefix === '' || prefix.endsWith('\n') ? prefix : `${prefix}\n`;
      const edited = `${header}${applied.body}${edit.append ?? ''}`;

      return {
        status: 'edited',
        files: [...files].map(([file, content]) => ({
          path: file,
          text: file === path ? edited : content,
        })),
      };
    })
    .exhaustive();
}
