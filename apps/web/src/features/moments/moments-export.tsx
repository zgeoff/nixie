import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useEffect, useRef } from 'react';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { useBrowserLock } from '../../system/lock/use-browser-lock.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { writeBlobDownload } from '../../system/utils/write-blob-download.ts';
import { readMomentsExport } from './read-moments-export.ts';

// Saves every moment as one JSON file. Locking the browser, or leaving the page, stops it with nothing
// saved.
export function MomentsExport(): ReactNode {
  const nixie = useNixieClient();
  const lock = useBrowserLock();
  const running = useRef<AbortController | null>(null);

  const save = useMutation({
    mutationFn: async () => {
      const controller = new AbortController();

      running.current = controller;

      const read = await readMomentsExport(nixie, controller.signal);

      const file = new Blob([`${JSON.stringify(read, null, 2)}\n`], { type: 'application/json' });

      writeBlobDownload(file, 'nixie-moments.json');

      return read.moments.length;
    },
  });

  useEffect(() => {
    const stop = lock.subscribe(() => {
      if (lock.readState().kind !== 'open') {
        running.current?.abort();
      }
    });

    return () => {
      stop();
      running.current?.abort();
    };
  }, [lock]);

  return (
    <div className={pageStyles.stack}>
      <Pressable
        kind="plain"
        size="medium"
        icon="download"
        label={save.isPending ? 'Exporting…' : 'Export'}
        disabled={save.isPending}
        onClick={() => {
          save.mutate();
        }}
      />
      {save.isSuccess ? (
        <p className={pageStyles.muted} role="status">
          Saved {save.data} {save.data === 1 ? 'moment' : 'moments'} as nixie-moments.json.
        </p>
      ) : null}
      {save.isError ? (
        <p role="alert">
          The export did not finish, so nothing was saved. {describeRequestError(save.error)}
        </p>
      ) : null}
    </div>
  );
}
