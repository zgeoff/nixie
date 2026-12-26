import { createContext } from 'react';
import type { RetryWait } from './types.ts';

// null while the conversation doesn't wait for its model.
export const RetryWaitContext = createContext<RetryWait | null>(null);
