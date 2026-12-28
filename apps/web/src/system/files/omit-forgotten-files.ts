import type { OutputOf } from '@heynixie/contract';
import type { InfiniteData, QueryClient } from '@tanstack/react-query';
import { buildOperationKey } from '../act/build-operation-query.ts';

type FilesPart = OutputOf<'files.list'>;

type FileFacts = FilesPart['files'][number];

// Apply the erase to every filter after cancelling the list reads in flight.
export function dropListedFile(client: QueryClient, file: string): void {
  const queryKey = [...buildOperationKey('files.list'), 'pages'];

  client.setQueriesData<InfiniteData<FilesPart>>(
    { queryKey },
    (list) =>
      list && {
        ...list,
        pages: list.pages.map((part) => omitForgottenFiles(part, { file })),
      },
  );
}

export function omitForgottenFiles(part: FilesPart, forgotten: Pick<FileFacts, 'file'>): FilesPart {
  return {
    ...part,
    files: part.files.filter((file) => file.file !== forgotten.file),
  };
}
