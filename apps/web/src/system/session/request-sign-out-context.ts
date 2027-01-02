import { createContext } from 'react';

export const RequestSignOutContext = createContext<(() => void) | null>(null);
