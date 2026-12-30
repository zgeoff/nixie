import type { WriteUpdate } from '@heynixie/agent';
import type { LiveFeeds } from '@heynixie/http-surface';
import { toWirePreview } from './to-wire-preview.ts';

// The loop's update subscriber, which sends each step of every agent's turns to the open feeds.
export function makePreviewWriter(live: Pick<LiveFeeds, 'writeTurnPreview'>): WriteUpdate {
  return (update) => {
    live.writeTurnPreview(toWirePreview(update));
  };
}
