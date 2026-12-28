import type { OutputOf } from '@heynixie/contract';

type FilesPart = OutputOf<'files.list'>;

type FileFacts = FilesPart['files'][number];

export function omitForgottenFiles(
  part: FilesPart,
  forgotten: Pick<FileFacts, 'file' | 'madeWith'>,
): FilesPart {
  return {
    ...part,
    files: part.files.filter((file) => file.file !== forgotten.file),
  };
}
