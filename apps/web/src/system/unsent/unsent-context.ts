import { createContext } from 'react';
import type { UnsentSender } from './create-unsent-sender.ts';

export const UnsentContext = createContext<UnsentSender | null>(null);
