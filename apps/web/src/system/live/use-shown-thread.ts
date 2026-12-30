import { useEffect } from 'react';
import { useLiveFeed } from './use-live-feed.ts';

// Tells nixie that you look at the thread, for as long as the component that calls it is on the page
// and the page is on screen.
export function useShownThread(threadID: string | null): void {
  const feed = useLiveFeed();

  useEffect(() => (threadID === null ? undefined : feed.showThread(threadID)), [feed, threadID]);
}
