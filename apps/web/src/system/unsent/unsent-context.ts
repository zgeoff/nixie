import { createContext } from 'react';
import type { UnsentSender } from './types.ts';

export const UnsentContext = createContext<UnsentSender | null>(null);
