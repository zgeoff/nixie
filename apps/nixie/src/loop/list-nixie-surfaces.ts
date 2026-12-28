import type { AgentSurface, ToolSurface } from '@heynixie/agent';
import { createToolSurface } from '@heynixie/tool-surface';
import { RESULT_QUOTE_TYPES } from './constants.ts';

export interface NixieExecute {
  readonly surface: AgentSurface;
}

// The ways a model uses the operations: the regular tools, and execute, which runs a script. Each stands
// by itself, so a line taken out is a surface that is gone, and its feature goes with it.
export function listNixieSurfaces(execute: NixieExecute): readonly AgentSurface[] {
  return [buildRegularSurface(), execute.surface];
}

// Activity keeps every subject touched by an action. The transcript needs only the links
// that can lead expiry from another result to this one. The script surface supplies its own.
export function buildRegularSurface(): AgentSurface {
  const regular = createToolSurface();

  return {
    operations: regular.operations,
    open: (host) => {
      const opened = regular.open(host);

      return {
        forStep: (step, options) => withResultQuotes(opened.forStep(step, options)),
      };
    },
  };
}

function withResultQuotes(tools: ToolSurface): ToolSurface {
  const useTool: ToolSurface['use'] = async (use) => {
    const outcome = await tools.use(use);

    return {
      ...outcome,
      sources: outcome.sources.filter((source) => RESULT_QUOTE_TYPES.has(source.type)),
    };
  };

  return { ...tools, use: useTool };
}
