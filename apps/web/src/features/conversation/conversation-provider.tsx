import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { useLiveFeed } from '../../system/live/use-live-feed.ts';
import type { OutboxProviderProps } from './outbox-provider.tsx';
import { OutboxProvider } from './outbox-provider.tsx';
import { pickRetryWait } from './pick-retry-wait.ts';
import { RetryWaitContext } from './retry-wait-context.ts';
import type { RetryWait } from './types.ts';

// What the conversation keeps above every page. The stream tells of a wait for the model once, which
// may be before the conversation's page shows, or while another page does.
export function ConversationProvider(props: OutboxProviderProps): ReactNode {
  const feed = useLiveFeed();
  const [retryWait, setRetryWait] = useState<RetryWait | null>(null);

  useEffect(
    () =>
      feed.subscribe((event) => {
        setRetryWait((current) => pickRetryWait(current, event));
      }),
    [feed],
  );

  return (
    <RetryWaitContext value={retryWait}>
      <OutboxProvider onSignedOut={props.onSignedOut}>{props.children}</OutboxProvider>
    </RetryWaitContext>
  );
}
