import { createContext } from 'react';
import type { LiveFeed } from './create-live-feed.ts';

export const LiveFeedContext = createContext<LiveFeed | null>(null);
