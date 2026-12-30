import type { ReactNode } from 'react';
import { useThreadOrigin } from '../../system/subjects/use-thread-origin.ts';
import type { MemoryItem, MemoryVersion } from './types.ts';

export interface MemoryWriterProps {
  readonly written: Pick<MemoryItem | MemoryVersion, 'writtenBy' | 'threadID' | 'model'>;
}

// Who wrote the words: you, or nixie, with where and with which model.
export function MemoryWriter(props: MemoryWriterProps): ReactNode {
  const written = props.written;

  const source =
    written.threadID === null || written.writtenBy !== 'assistant'
      ? null
      : { threadID: written.threadID, atMs: null };

  const origin = useThreadOrigin(source).origin;

  if (written.writtenBy === null) {
    return null;
  }

  if (written.writtenBy === 'owner') {
    return <>Written by you</>;
  }

  return (
    <>
      Written by nixie
      {origin === null ? '' : ` in ${origin.label}`}
      {written.model === null ? '' : ` with ${written.model}`}
    </>
  );
}
