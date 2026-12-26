import { createContext } from 'react';
import type { Actor } from '../session/use-session.ts';

export const YouContext = createContext<Actor | null>(null);
