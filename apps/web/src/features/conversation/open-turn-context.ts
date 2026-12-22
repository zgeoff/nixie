import { createContext } from 'react';

// The ID of the conversation's open turn, or null while none is open.
export const OpenTurnContext = createContext<string | null>(null);
