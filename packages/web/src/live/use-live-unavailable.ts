import { useSyncExternalStore } from 'react';
import { useLiveFeed } from './use-live-feed.ts';

export function useLiveUnavailable(): boolean {
  const feed = useLiveFeed();

  return !useSyncExternalStore(feed.subscribeToAvailability, feed.isAvailable);
}
