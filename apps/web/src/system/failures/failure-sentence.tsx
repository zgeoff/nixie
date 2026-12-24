import type { OutputOf } from '@heynixie/contract';
import type { ReactNode } from 'react';
import { ShownTime } from '../shell/shown-time.tsx';

export interface FailureSentenceProps {
  readonly entry: OutputOf<'kernel.status'>['failing'][number];
}

export function FailureSentence(props: FailureSentenceProps): ReactNode {
  const entry = props.entry;
  const since = <ShownTime atMs={entry.sinceMs} />;

  if (entry.send !== undefined) {
    return (
      <p>
        {entry.send.operation} is waiting to go out since {since}, because nixie could not check
        your rules: {entry.reason}. nixie keeps trying.
      </p>
    );
  }

  if (entry.untilRestart === true) {
    return (
      <p>
        {entry.worker} stopped at {since}: {entry.reason}. It misses anything newer until nixie
        restarts.
      </p>
    );
  }

  if (entry.needsRebuild === true) {
    return (
      <p>
        {entry.worker} lacks something nixie could not read at {since}: {entry.reason}. nixie builds
        it again each time it starts.
      </p>
    );
  }

  if (entry.notRetried === true) {
    return (
      <p>
        {entry.worker} failed at {since}: {entry.reason}. nixie does not try it again.
      </p>
    );
  }

  return (
    <p>
      {entry.worker} keeps failing since {since}: {entry.reason}. nixie keeps trying.
    </p>
  );
}
