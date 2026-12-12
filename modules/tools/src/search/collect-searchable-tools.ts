import type { ToolCallOptions } from '../call-record/tool-call-options';
import { findToolHint } from '../deferral/find-tool-hint';
import { findHeldToolName } from '../tool-name/find-held-tool-name';
import type { SearchableTool } from './types';

// The text a search matches for each deferred tool the run still holds, under the name the model
// reads. A deferred name that no longer holds a tool is left out, so a search never loads it.
export function collectSearchableTools(
  deferred: readonly string[],
  liveNames: readonly string[],
  options: Pick<ToolCallOptions, 'registry' | 'toolGroups'>,
): SearchableTool[] {
  return deferred.flatMap((modelName) => {
    const name = findHeldToolName(modelName, liveNames);
    const registered = name === null ? null : options.registry.findTool(name);

    if (name === null || registered === null) {
      return [];
    }

    const properties = registered.definition.input['properties'];

    return [
      {
        name: modelName,
        description: registered.definition.description,
        argumentNames:
          typeof properties === 'object' && properties !== null ? Object.keys(properties) : [],
        hint:
          options.toolGroups === undefined
            ? null
            : findToolHint(name, options.registry.serverIDs, options.toolGroups),
      },
    ];
  });
}
