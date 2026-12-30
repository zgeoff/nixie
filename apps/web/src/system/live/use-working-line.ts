import { useEffect, useState } from 'react';
import type { InboxID } from '../types.ts';
import { pickWorkingLine } from './pick-working-line.ts';
import { useLiveFeed } from './use-live-feed.ts';

// What the assistant is doing now in the thread, in one short phrase, or null for none.
export function useWorkingLine(threadID: InboxID | null): string | null {
  const feed = useLiveFeed();
  const [line, setLine] = useState<string | null>(null);

  useEffect(
    () =>
      feed.subscribe((event) => {
        setLine((current) => pickWorkingLine(current, event, threadID));
      }),
    [feed, threadID],
  );

  return line;
}
