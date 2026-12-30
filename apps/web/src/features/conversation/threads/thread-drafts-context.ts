import { createContext } from 'react';
import type { Draft } from '../composer/types.ts';

export const ThreadDraftsContext = createContext<{
  readonly drafts: ReadonlyMap<string, Draft>;
  readonly update: (threadID: string, change: (draft: Draft) => Draft) => void;
} | null>(null);
