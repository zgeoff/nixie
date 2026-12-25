import type { ReactNode } from 'react';
import { useSubjectNames } from '../../system/subjects/use-subject-names.ts';
import { toWriterSubject } from './to-writer-subject.ts';
import type { MemoryItem, MemoryVersion } from './types.ts';

export interface MemoryWriterProps {
  readonly written: Pick<MemoryItem | MemoryVersion, 'writtenBy' | 'threadID' | 'model'>;
}

// Who wrote the words: you, or nixie, with where and with which model.
export function MemoryWriter(props: MemoryWriterProps): ReactNode {
  const written = props.written;
  const subject = written.threadID === null ? null : toWriterSubject(written.threadID);
  const subjects = subject === null ? [] : [subject];
  const [name] = useSubjectNames(subjects);
  const place = written.threadID !== null && subject === null ? 'a task' : name;

  if (written.writtenBy === null) {
    return null;
  }

  if (written.writtenBy === 'owner') {
    return <>Written by you</>;
  }

  return (
    <>
      Written by nixie
      {place === undefined ? '' : ` in ${place}`}
      {written.model === null ? '' : ` with ${written.model}`}
    </>
  );
}
