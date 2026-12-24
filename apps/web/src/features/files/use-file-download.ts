import type { OpenedFile } from '@heynixie/contract';
import { useMutation } from '@tanstack/react-query';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { writeBlobDownload } from '../../system/utils/write-blob-download.ts';

export interface FileDownload {
  readonly start: () => void;
  readonly isPending: boolean;

  // why nothing was saved, or null
  readonly failure: OpenedFile | Error | null;
}

interface NamedFile {
  readonly id: string;
  readonly name: string;
}

// Saves a file under its name. The bytes stay a blob, so the page never navigates to them.
export function useFileDownload(file: NamedFile): FileDownload {
  const nixie = useNixieClient();

  const download = useMutation({
    mutationFn: async () => {
      const opened = await nixie.client.openFile(file.id);

      if (opened.kind === 'opened') {
        writeBlobDownload(opened.file, file.name);
      }

      return opened;
    },
  });

  const refused =
    download.data !== undefined && download.data.kind !== 'opened' ? download.data : null;

  return {
    start: () => {
      download.mutate();
    },
    isPending: download.isPending,
    failure: download.error ?? refused,
  };
}
