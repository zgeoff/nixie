import type { ReactNode } from 'react';
import { useCallback, useMemo, useState } from 'react';
import { PopupThreadsContext } from './popup-threads-context.ts';

export interface PopupThreadsProviderProps {
  readonly children: ReactNode;
}

// Knows what the page shows, so the one pop-up above every page shows its cards too.
export function PopupThreadsProvider(props: PopupThreadsProviderProps): ReactNode {
  const [shownIDs, setShownIDs] = useState<readonly string[]>([]);
  const [shownQuestionIDs, setShownQuestionIDs] = useState<readonly string[]>([]);

  const show = useCallback((threadID: string) => {
    setShownIDs((current) => [...current, threadID]);

    return () => {
      setShownIDs((current) => current.toSpliced(current.indexOf(threadID), 1));
    };
  }, []);

  const showQuestions = useCallback((questionIDs: readonly string[]) => {
    setShownQuestionIDs((current) => [...current, ...questionIDs]);

    return () => {
      setShownQuestionIDs((current) =>
        questionIDs.reduce((left, id) => left.toSpliced(left.indexOf(id), 1), current),
      );
    };
  }, []);

  const threads = useMemo(
    () => ({ shownIDs, shownQuestionIDs, show, showQuestions }),
    [shownIDs, shownQuestionIDs, show, showQuestions],
  );

  return <PopupThreadsContext value={threads}>{props.children}</PopupThreadsContext>;
}
