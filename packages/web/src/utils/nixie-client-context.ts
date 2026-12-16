import { createContext } from 'react';
import type { NixieClient } from '../types.ts';

export const NixieClientContext = createContext<NixieClient | null>(null);
