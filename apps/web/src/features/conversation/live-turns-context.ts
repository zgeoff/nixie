import { createContext } from 'react';
import type { LiveTurn } from './types.ts';

// The open turn of each inbox that has one, by the inbox's ID.
export const LiveTurnsContext = createContext<ReadonlyMap<string, LiveTurn>>(new Map());
