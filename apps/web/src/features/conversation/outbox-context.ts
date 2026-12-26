import { createContext } from 'react';
import type { Outbox } from './use-outbox.ts';

export const OutboxContext = createContext<Outbox | null>(null);
