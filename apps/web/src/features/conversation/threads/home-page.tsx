import { useQuery } from '@tanstack/react-query';
import { Navigate } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { readRefusalKind } from '../../../system/act/read-refusal-kind.ts';
import { runRead } from '../../../system/act/run-read.ts';
import { describeRequestError } from '../../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import type { ThreadID } from '../types.ts';
import { pickHomePath } from './pick-home-path.ts';
import { useLastThread } from './use-last-thread.ts';

// '/' holds no page of its own. It replaces itself with a thread's, so Back never returns to it.
export function HomePage(): ReactNode {
  const lastThread = useLastThread();
  const [last] = useState(lastThread.read);
  const [isGone, setGone] = useState(false);

  const onGone = (): void => {
    lastThread.clear();

    setGone(true);
  };

  return last === null || isGone ? <OpenNewest /> : <OpenLast last={last} onGone={onGone} />;
}

function OpenNewest(): ReactNode {
  const nixie = useNixieClient();

  const list = useQuery({
    queryKey: ['home-newest-thread'],
    queryFn: (context) => runRead(nixie, 'conversation.list', {}, { signal: context.signal }),
    gcTime: 0,
  });

  // A list that didn't load is never taken for an empty one.
  if (list.data !== undefined) {
    return <Navigate replace to={pickHomePath(null, list.data.items[0]?.threadID ?? null)} />;
  }

  if (!list.isError) {
    return <Opening />;
  }

  return (
    <main className={pageStyles.page}>
      <p role="alert">
        The threads did not load. {describeRequestError(list.error)}{' '}
        <button
          className={pageStyles.button}
          type="button"
          onClick={() => {
            void list.refetch();
          }}
        >
          Try again
        </button>
      </p>
    </main>
  );
}

function Opening(): ReactNode {
  return (
    <main className={pageStyles.page}>
      <p role="status">Opening…</p>
    </main>
  );
}

interface OpenLastProps {
  readonly last: ThreadID;
  readonly onGone: () => void;
}

// Only nixie's answer that no thread has the ID gives it up. When the read fails any other way, the
// thread's own page opens and shows why.
function OpenLast(props: OpenLastProps): ReactNode {
  const nixie = useNixieClient();
  const last = props.last;
  const onGone = props.onGone;

  const read = useQuery({
    queryKey: ['home-last-thread', last],
    queryFn: (context) =>
      runRead(nixie, 'conversation.read-thread', { threadID: last }, { signal: context.signal }),
    gcTime: 0,
    retry: false,
    networkMode: 'always',
  });

  const isUnknown = read.isError && readRefusalKind(read.error) === 'unknown-thread';

  useEffect(() => {
    if (isUnknown) {
      onGone();
    }
  }, [isUnknown, onGone]);

  if (read.isPending || isUnknown) {
    return <Opening />;
  }

  return <Navigate replace to={pickHomePath(last, null)} />;
}
