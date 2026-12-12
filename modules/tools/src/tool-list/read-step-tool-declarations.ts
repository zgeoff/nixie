import type { ToolDeclaration } from '@heynixie/wire/loop';
import invariant from 'tiny-invariant';
import type { ToolCallOptions } from '../call-record/tool-call-options';
import { isToolDeferred } from '../deferral/is-tool-deferred';
import { toolSearchName } from '../search/constants';
import type { ToolRun } from '../types';
import { pickStepDeclarations } from './pick-step-declarations';
import { readToolDeclarations } from './read-tool-declarations';

// The tool list a loop step's opening holds, under the names the model reads, with the search
// tool and each deferred tool's flag when the step's profile has tool search on.
export async function readStepToolDeclarations(
  run: Pick<ToolRun, 'tools' | 'connectionPins'>,
  options: Pick<ToolCallOptions, 'registry' | 'readConnectionScope'>,
  toolSearch: boolean,
): Promise<ToolDeclaration[]> {
  const declarations = await readToolDeclarations(run, options);

  const listed = declarations.map((declaration) => ({
    declaration,
    isDeferred: isToolDeferred(declaration.name, options.registry),
  }));

  const search = toolSearch ? readSearchDeclaration(options) : null;

  return pickStepDeclarations(listed, search);
}

function readSearchDeclaration(options: Pick<ToolCallOptions, 'registry'>): ToolDeclaration {
  const search = options.registry.findTool(toolSearchName);

  invariant(search !== null, `a loop step with tool search on needs ${toolSearchName} registered`);

  return {
    name: toolSearchName,
    description: search.definition.description,
    inputSchema: { ...search.definition.input, type: 'object' },
  };
}
