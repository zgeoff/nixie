import { createContext } from 'react';

// Tells the dialog that added a passkey that what it offered to do next is done.
export const PasskeyStepContext = createContext<() => void>(() => {});
