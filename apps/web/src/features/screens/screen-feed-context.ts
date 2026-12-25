import { createContext } from 'react';
import type { ScreenFeed } from './types.ts';

export const ScreenFeedContext = createContext<ScreenFeed | null>(null);
