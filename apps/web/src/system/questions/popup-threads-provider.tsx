import type { ReactNode } from 'react';
import { useCallback, useMemo, useState } from 'react';
import type { InboxID } from '../types.ts';
import { PopupThreadsContext } from './popup-threads-context.ts';

export interface PopupThreadsProviderProps {
  readonly children: ReactNode;
}

// Knows which threads the page shows, so the one pop-up above every page shows their cards too.
export function PopupThreadsProvider(props: PopupThreadsProviderProps): ReactNode {
  const [shownIDs, setShownIDs] = useState<readonly string[]>([]);

  const show = useCallback((threadID: InboxID) => {
    setShownIDs((current) => [...current, threadID]);

    return () => {
      setShownIDs((current) => {
        const next = [...current];

        next.splice(current.indexOf(threadID), 1);

        return next;
      });
    };
  }, []);

  const threads = useMemo(() => ({ shownIDs, show }), [shownIDs, show]);

  return <PopupThreadsContext value={threads}>{props.children}</PopupThreadsContext>;
}
