import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { css } from '../styled-system/css';
import { useNixieClient } from '../utils/use-nixie-client';
import { writeBlobDownload } from '../utils/write-blob-download';

const section = css({ alignItems: 'baseline', display: 'flex', gap: '2', marginBlock: '3' });

export function MemoryExportButton(): ReactNode {
  const nixie = useNixieClient();
  const [actionID, setActionID] = useState(() => crypto.randomUUID());
  const writing = useRef<AbortController | null>(null);

  useEffect(() => () => writing.current?.abort(), []);

  const exported = useMutation({
    mutationFn: () => {
      writing.current = new AbortController();

      return writeExportFile(nixie, actionID, writing.current.signal);
    },
    onSuccess: (outcome) => {
      if (outcome === 'saved') {
        setActionID(crypto.randomUUID());
      }
    },
  });

  return (
    <section aria-label="Export" className={section}>
      <button
        disabled={exported.isPending}
        onClick={() => {
          exported.mutate();
        }}
        type="button"
      >
        Export memory
      </button>
      <span>{formatStatus(exported.status, exported.data)}</span>
      {exported.isError ? <p role="alert">The export did not finish. Try again.</p> : null}
    </section>
  );
}

type ExportOutcome = 'saved' | 'cancelled';

interface FileType {
  readonly description: string;
  readonly accept: Readonly<Record<string, readonly string[]>>;
}

const jsonTypes: readonly FileType[] = [
  { description: 'JSON file', accept: { 'application/json': ['.json'] } },
];

async function writeExportFile(
  nixie: ReturnType<typeof useNixieClient>,
  actionID: string,
  signal: AbortSignal,
): Promise<ExportOutcome> {
  const fileName = `nixie-memory-${new Date(nixie.clock.now()).toISOString().slice(0, 10)}.json`;
  const showSaveFilePicker = findSaveFilePicker();

  if (showSaveFilePicker === null) {
    await writeDownload(nixie.client, actionID, fileName, signal);

    return 'saved';
  }

  const handle = await showSaveFilePicker({ suggestedName: fileName, types: jsonTypes }).catch(
    (error: unknown) => {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return null;
      }

      throw error;
    },
  );

  if (handle === null) {
    return 'cancelled';
  }

  await writePickedFile(handle, nixie.client, actionID, signal);

  return 'saved';
}

function findSaveFilePicker(): ShowSaveFilePicker | null {
  const picker = globalThis.showSaveFilePicker;

  // The browser refuses a call to the picker with no window as its receiver.
  return picker === undefined ? null : picker.bind(globalThis);
}

type NixieClient = ReturnType<typeof useNixieClient>['client'];

async function writeDownload(
  client: NixieClient,
  actionID: string,
  fileName: string,
  signal: AbortSignal,
): Promise<void> {
  const blob = await readExportBlob(client, actionID, signal);

  signal.throwIfAborted();

  writeBlobDownload(blob, fileName);
}

async function readExportBlob(
  client: NixieClient,
  actionID: string,
  signal: AbortSignal,
): Promise<Blob> {
  const chunks = await Array.fromAsync(readExportChunks(client, actionID, signal));

  return new Blob(chunks, { type: 'application/json' });
}

async function* readExportChunks(
  client: NixieClient,
  actionID: string,
  signal: AbortSignal,
): AsyncGenerator<string> {
  const events = await client.memory.export({ clientActionID: actionID }, { signal });

  let isComplete = false;

  for await (const event of events) {
    if ('chunk' in event) {
      yield event.chunk;
    } else {
      isComplete = true;
    }
  }

  if (!isComplete) {
    throw new Error('the export stream ended before the export completed');
  }
}

async function writePickedFile(
  handle: Readonly<FileSystemFileHandle>,
  client: NixieClient,
  actionID: string,
  signal: AbortSignal,
): Promise<void> {
  signal.throwIfAborted();

  const file = await handle.createWritable();

  try {
    for await (const chunk of readExportChunks(client, actionID, signal)) {
      signal.throwIfAborted();

      await file.write(chunk);
    }

    signal.throwIfAborted();
  } catch (error) {
    await file.abort();

    throw error;
  }

  await file.close();
}

type MutationStatus = 'idle' | 'pending' | 'success' | 'error';

function formatStatus(status: MutationStatus, outcome: ExportOutcome | undefined): string | null {
  if (status === 'pending') {
    return 'Exporting…';
  }

  return status === 'success' && outcome === 'saved' ? 'Saved the export.' : null;
}
