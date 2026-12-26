import type { AgentSurface } from '@heynixie/agent';
import { createToolSurface } from '@heynixie/tool-surface';

export interface NixieExecute {
  readonly surface: AgentSurface;
}

// The ways a model uses the operations: the regular tools, and execute, which runs a script. Each stands
// by itself, so a line taken out is a surface that is gone, and its feature goes with it.
export function listNixieSurfaces(execute: NixieExecute): readonly AgentSurface[] {
  return [createToolSurface(), execute.surface];
}
