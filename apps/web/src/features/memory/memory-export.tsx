import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useEffect, useRef } from 'react';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { useBrowserLock } from '../../system/lock/use-browser-lock.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { writeBlobDownload } from '../../system/utils/write-blob-download.ts';
import { readMemoryExport } from './read-memory-export.ts';

class LockedError extends Error {
  override readonly name = 'LockedError';
}

// Saves all of memory as one JSON file. A lock takes the page away, which stops the read, and a read
// that did not finish saves nothing.
export function MemoryExport(): ReactNode {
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
    <div className={pageStyles.actions}>
      <button
        className={pageStyles.button}
        disabled={save.isPending}
        onClick={() => {
          save.mutate();
        }}
        type="button"
      >
        {save.isPending ? 'Exporting…' : 'Export'}
      </button>
      {save.isSuccess ? <p role="status">nixie saved all of memory as a file.</p> : null}
      {save.isError ? (
        <p role="alert">
          The export saved nothing.{' '}
          {save.error instanceof LockedError
            ? 'This browser locked before it was ready.'
            : describeRequestError(save.error)}
        </p>
      ) : null}
    </div>
  );
}
