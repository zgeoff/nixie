import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { useLiveFeed } from '../../system/live/use-live-feed.ts';
import type { InboxID } from '../../system/types.ts';
import { LiveTurnsContext } from './live-turns-context.ts';
import type { OutboxProviderProps } from './outbox-provider.tsx';
import { OutboxProvider } from './outbox-provider.tsx';
import { pickLiveTurns } from './pick-live-turns.ts';
import { ThreadDraftsProvider } from './threads/thread-drafts-provider.tsx';
import type { LiveTurn } from './types.ts';

// What the conversation keeps above every page. The stream tells of a turn and of its wait for the
// model once, which may be before the page of its thread shows, or while another page does.
export function ConversationProvider(props: OutboxProviderProps): ReactNode {
  const feed = useLiveFeed();
  const [liveTurns, setLiveTurns] = useState<ReadonlyMap<InboxID, LiveTurn>>(new Map());

  useEffect(
    () =>
      feed.subscribe((event) => {
        setLiveTurns((current) => pickLiveTurns(current, event));
      }),
    [feed],
  );

  return (
    <LiveTurnsContext value={liveTurns}>
      <OutboxProvider>
        <ThreadDraftsProvider>{props.children}</ThreadDraftsProvider>
      </OutboxProvider>
    </LiveTurnsContext>
  );
}
