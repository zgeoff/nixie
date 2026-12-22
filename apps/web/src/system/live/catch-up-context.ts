import { createContext } from 'react';

// Whether the page came back to the screen and may still show an old state.
export const CatchUpContext = createContext(false);
