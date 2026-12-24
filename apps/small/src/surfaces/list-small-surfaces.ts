import type { AgentSurface } from '@heynixie/agent';
import type { SmallExecute } from '../types.ts';

// The model works through scripts alone. To give it the regular tools too, list createToolSurface here.
export function listSmallSurfaces(execute: SmallExecute): readonly AgentSurface[] {
  return [execute.surface];
}
