import { defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { codingActionDeclarations } from '../connector/coding-declarations';
import { codingToolNames } from '../connector/coding-tool-names';

// The actions that the runner queues and no model calls: `coding.spawn` and `coding.stop`. The
// tool registry declares them, so the snapshot's rules and effects cover them. `coding.steer` and
// `coding.message` are model tools that queue an action under their own name.
export function buildCodingActionTools(): ToolDefinition[] {
  return [codingToolNames.spawn, codingToolNames.stop].map((name) => {
    const declaration = codingActionDeclarations.get(name);

    invariant(declaration, `${name} has a declaration`);

    return defineTool({
      name,
      description:
        name === codingToolNames.spawn
          ? 'Starts the coding session of a coding task.'
          : "Stops a coding task's session.",
      input: z.looseObject({}),
      output: z.looseObject({}),
      declaration,
      execution: 'queued',
      run: () => Promise.resolve({ status: 'error', message: `${name} runs only queued` }),
    });
  });
}
