import { FormDialog } from '@heynixie/design-system';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useEffect, useRef } from 'react';
import { PressError } from '../../system/act/press-error.tsx';
import { useBrowserLock } from '../../system/lock/use-browser-lock.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { writeBlobDownload } from '../../system/utils/write-blob-download.ts';
import { readMemoryExport } from './read-memory-export.ts';

class LockedError extends Error {
  override readonly name = 'LockedError';
}

interface MemoryExportProps {
  readonly onClose: () => void;
}

// Saves all of memory as one JSON file. Closing the dialog stops the read, as a lock does by taking
// the page away, and a read that did not finish saves nothing.
export function MemoryExport(props: MemoryExportProps): ReactNode {
  const nixie = useNixieClient();
  const lock = useBrowserLock();
  const reading = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      reading.current?.abort();
    },
    [],
  );

  const save = useMutation({
    mutationFn: async () => {
      const controller = new AbortController();

      reading.current = controller;

      const file = await readMemoryExport(nixie, controller.signal);

      // A cover leaves the page mounted, so the lock may have come while the last page was read.
      if (lock.readState().kind !== 'open') {
        throw new LockedError('this browser locked before the file was ready');
      }

      const day = new Date(file.exportedAtMs).toISOString().slice(0, 10);

      writeBlobDownload(
        new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' }),
        `nixie-memory-${day}.json`,
      );
    },
  });

  return (
    <FormDialog
      canSubmit={!save.isPending}
      cancelLabel="Close"
      heading="Export memory"
      isPending={false}
      onClose={props.onClose}
      onSubmit={() => {
        save.mutate();
      }}
      status={
        <>
          {save.isSuccess ? <p role="status">nixie saved all of memory as a file.</p> : null}
          {save.error instanceof LockedError ? (
            <p role="alert">The export saved nothing. This browser locked before it was ready.</p>
          ) : (
            <PressError error={save.error}>The export saved nothing.</PressError>
          )}
        </>
      }
      submitLabel={save.isPending ? 'Exporting…' : 'Export'}
    >
      <p>
        Saves every agent’s memories as one JSON file, including retired items. Filters and
        selections don’t apply.
      </p>
    </FormDialog>
  );
}
