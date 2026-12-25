import { createContext } from 'react';

// Ends the session on nixie, and rejects when nixie did not confirm it.
export type SignOut = () => Promise<void>;

export const SignOutContext = createContext<SignOut | null>(null);
