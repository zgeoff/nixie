import { createContext } from 'react';

// The names of the modules whose notices come first, in order.
export const NoticeOrderContext = createContext<readonly string[]>([]);
