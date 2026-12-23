import type { ToolDeclaration } from '@heynixie/wire/loop';
import type { ToolCallOptions } from '../call-record/tool-call-options';
import { buildListedInput } from '../connection/build-listed-input';
import { collectReachableConnections } from '../connection/collect-reachable-connections';
import { findToolPins } from '../connection/find-tool-pins';
import type { ToolRun } from '../types';
import { readLiveTools } from './read-live-tools';

interface ToolDeclarations {
  readonly declarations: ToolDeclaration[];
  readonly serverIDs: readonly string[];
}

// The tools the run's model may call now, each with the input schema it reads: a pinned tool's
// schema lists only the connections that are not forgotten.
export async function readToolDeclarations(
  run: Pick<ToolRun, 'tools' | 'connectionPins'>,
  options: Pick<ToolCallOptions, 'registry' | 'readConnectionScope'>,
): Promise<ToolDeclarations> {
  const live = await readLiveTools(run, options);

  const declarations = live.names.flatMap((name) => {
    const registered = options.registry.findTool(name);

    if (registered === null) {
      return [];
    }

    const pinned = findToolPins(run.connectionPins, name);

    const input =
      pinned === undefined || live.connections === null
        ? registered.definition.input
        : buildListedInput(
            registered.definition.input,
            collectReachableConnections(pinned, live.connections),
          );

    return [
      {
        name,
        description: registered.definition.description,
        inputSchema: { ...input, type: 'object' },
      },
    ];
  });

  return { declarations, serverIDs: live.serverIDs };
}
