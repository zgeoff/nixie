import type { OpenedFile } from '@heynixie/contract';
import { CancelledError, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { writeBlobDownload } from '../../system/utils/write-blob-download.ts';
import type { NamedFile } from './types.ts';

export interface FileDownload {
  readonly start: () => void;
  readonly isPending: boolean;

  // why nothing was saved, or null
  readonly failure: OpenedFile | Error | null;
}

// Saves a file under its name. The bytes stay a blob, so the page never navigates to them.
export function useFileDownload(file: NamedFile): FileDownload {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();

  const download = useMutation({
    mutationFn: async () => {
      const opened = await queryClient.query({
        queryKey: ['file', file.id, 'download'],
        queryFn: () => nixie.client.openFile(file.id),
        gcTime: 0,
        retry: false,
      });

      if (opened.kind === 'opened') {
        writeBlobDownload(opened.file, file.name);

        return null;
      }

      return opened;
    },
  });

  return {
    start: () => {
      download.mutate();
    },
    isPending: download.isPending,
    failure:
      download.error instanceof CancelledError ? null : (download.error ?? download.data ?? null),
  };
}
