import type { OutputOf } from '@heynixie/contract';
import type { SubjectRef } from '../../system/modules/types.ts';

type FilesPart = OutputOf<'files.list'>;

type FileFacts = FilesPart['files'][number];

// The part of the list without what a forget of the file took: the file alone, or every file made
// with it.
export function omitForgottenFiles(
  part: FilesPart,
  forgotten: Pick<FileFacts, 'file' | 'madeWith'>,
  takesAllMadeWith: boolean,
): FilesPart {
  return {
    ...part,
    files: part.files.filter(
      (file) =>
        file.file !== forgotten.file &&
        !(takesAllMadeWith && isSameSubject(file.madeWith, forgotten.madeWith)),
    ),
  };
}

function isSameSubject(first: SubjectRef | null, second: SubjectRef | null): boolean {
  return first !== null && second !== null && first.type === second.type && first.id === second.id;
}
