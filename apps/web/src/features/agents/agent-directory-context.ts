import { createContext } from 'react';
import type { AgentDirectory } from './types.ts';

export const AgentDirectoryContext = createContext<AgentDirectory>({
  sources: {},
  tools: [],
  hasAllTools: false,
  defaultModel: 'Default',
});
