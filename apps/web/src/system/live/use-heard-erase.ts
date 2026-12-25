import { use, useEffect, useState } from 'react';
import { CatchUpContext } from './catch-up-context.ts';
import { ERASED_EVENT_KIND } from './constants.ts';
import { LiveFeedContext } from './live-feed-context.ts';

// Whether a forget may have erased something since this first showed: an erase came, or the page left
// the screen, where it hears none.
export function useHeardErase(): boolean {
  const feed = use(LiveFeedContext);
  const catchUp = use(CatchUpContext);
  const [hasHeard, setHeard] = useState(false);

  useEffect(
    () =>
      feed?.subscribe((event) => {
        if (event.kind === 'event' && event.event.eventKind === ERASED_EVENT_KIND) {
          setHeard(true);
        }
      }),
    [feed],
  );

  if (!hasHeard && catchUp.late === 'all') {
    setHeard(true);
  }

  return hasHeard;
}
