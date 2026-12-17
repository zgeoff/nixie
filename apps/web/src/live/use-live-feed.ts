import { use } from 'react';
import invariant from 'tiny-invariant';
import type { LiveFeed } from './create-live-feed.ts';
import { LiveFeedContext } from './live-feed-context.ts';

export function useLiveFeed(): LiveFeed {
  const feed = use(LiveFeedContext);

  invariant(feed, 'render inside the live provider');

  return feed;
}
