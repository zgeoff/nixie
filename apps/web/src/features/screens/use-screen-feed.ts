import { use, useSyncExternalStore } from 'react';
import invariant from 'tiny-invariant';
import { ScreenFeedContext } from './screen-feed-context.ts';
import type { ScreenFeed, ScreenState } from './types.ts';

export interface HeldScreen {
  readonly feed: ScreenFeed;
  readonly state: ScreenState;
}

export function useScreenFeed(): HeldScreen {
  const feed = use(ScreenFeedContext);

  invariant(feed !== null, 'the screen has a feed above it');

  const state = useSyncExternalStore(feed.subscribe, feed.readState);

  return { feed, state };
}
