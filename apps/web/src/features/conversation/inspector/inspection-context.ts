import { createContext } from 'react';
import type { ReplyDetails } from './types.ts';

export const InspectionContext = createContext<{
  readonly isOn: boolean;
  readonly replies: ReadonlyMap<string, ReplyDetails>;
  readonly foldedTurns: ReadonlySet<string>;
  readonly toggle: () => void;
  readonly selectedMessageID: string | null;
  readonly closeReply: () => void;
  readonly selectReply: (messageID: string) => void;
} | null>(null);
