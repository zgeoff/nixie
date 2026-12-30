import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { useLiveFeed } from '../../system/live/use-live-feed.ts';
import { OpenTurnContext } from './open-turn-context.ts';
import type { OutboxProviderProps } from './outbox-provider.tsx';
import { OutboxProvider } from './outbox-provider.tsx';
import { pickOpenTurnID } from './pick-open-turn-id.ts';
import { pickRetryWait } from './pick-retry-wait.ts';
import { RetryWaitContext } from './retry-wait-context.ts';
import { ThreadDraftsProvider } from './threads/thread-drafts-provider.tsx';
import type { RetryWait } from './types.ts';

// What the conversation keeps above every page. The stream tells of a turn and of its wait for the
// model once, which may be before the conversation's page shows, or while another page does.
export function ConversationProvider(props: OutboxProviderProps): ReactNode {
  const feed = useLiveFeed();
  const [openTurnID, setOpenTurnID] = useState<string | null>(null);
  const [retryWait, setRetryWait] = useState<RetryWait | null>(null);

  useEffect(
    () =>
      feed.subscribe((event) => {
        setOpenTurnID((current) => pickOpenTurnID(current, event));
        setRetryWait((current) => pickRetryWait(current, event));
      }),
    [feed],
  );

  return (
    <OpenTurnContext value={openTurnID}>
      <RetryWaitContext value={retryWait}>
        <OutboxProvider>
          <ThreadDraftsProvider>{props.children}</ThreadDraftsProvider>
        </OutboxProvider>
      </RetryWaitContext>
    </OpenTurnContext>
  );
}
