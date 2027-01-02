import { createContext } from 'react';
import type { RefCallback } from 'react';

// A page can keep the shell controls beside its own on wider screens.
export const PageToolsContext = createContext<RefCallback<HTMLDivElement> | null>(null);
