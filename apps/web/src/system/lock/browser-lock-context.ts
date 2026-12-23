import { createContext } from 'react';
import type { BrowserLock } from './types.ts';

export const BrowserLockContext = createContext<BrowserLock | null>(null);
