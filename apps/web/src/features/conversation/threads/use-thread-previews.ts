import { useEffect, useRef, useState } from 'react';
import { useLiveFeed } from '../../../system/live/use-live-feed.ts';
import { applyConversationChange, emptyLiveConversation } from '../apply-conversation-change.ts';
import { pickRetryWait } from '../pick-retry-wait.ts';
import type { RetryWait } from '../types.ts';

export function useThreadPreviews(inboxID: string | null, newestMessageID: string | null) {
  const feed = useLiveFeed();
  const [live, setLive] = useState(emptyLiveConversation);
  const [retryWait, setRetryWait] = useState<RetryWait | null>(null);
  const latest = useRef(newestMessageID);

  latest.current = newestMessageID;

  useEffect(
    () =>
      feed.subscribe((event) => {
        if (event.kind === 'opened') {
          setLive(emptyLiveConversation);
          setRetryWait(null);
        } else if (event.kind === 'preview' && event.preview.threadID === inboxID) {
          const afterMessageID = latest.current;

          setLive((current) => applyConversationChange(current, event, afterMessageID));
          setRetryWait((current) => pickRetryWait(current, event, inboxID));
        }
      }),
    [feed, inboxID],
  );

  return { live, retryWait };
}
