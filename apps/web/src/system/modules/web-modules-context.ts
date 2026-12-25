import { createContext } from 'react';
import type { WebModule } from './types.ts';

export const WebModulesContext = createContext<readonly WebModule<string>[] | null>(null);
