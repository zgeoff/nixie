import { createContext } from 'react';

export const InspectionContext = createContext<{
  readonly isOn: boolean;
  readonly toggle: () => void;
  readonly selectedMessageID: string | null;
  readonly selectReply: (messageID: string) => void;
} | null>(null);
