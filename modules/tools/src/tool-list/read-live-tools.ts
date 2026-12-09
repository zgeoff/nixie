import type { ConnectionChoice, ToolCallOptions } from '../call-record/tool-call-options';
import { collectReachableTools } from '../connection/collect-reachable-tools';
import { collectHeldToolNames } from '../tool-name/collect-held-tool-names';
import type { ToolRun } from '../types';

export interface LiveTools {
  readonly names: readonly string[];

  // the connections that are not forgotten, or null when nixie reads no connection scope
  readonly connections: readonly ConnectionChoice[] | null;
}

// The run's tools at the moment of the read: each listed name resolved against the registry as it
// stands, minus the ones held back. The list and the scope check of a call read the same names, so
// a tool a server exposes after the run starts is in both.
export async function readLiveTools(
  run: Pick<ToolRun, 'tools' | 'connectionPins'>,
  options: Pick<ToolCallOptions, 'registry' | 'readConnectionScope'>,
): Promise<LiveTools> {
  const scope = await options.readConnectionScope?.();

  const heldBack = new Set(scope?.heldBack);

  const connections = scope?.connections ?? null;

  const liveIDs =
    connections === null ? null : new Set(connections.map((choice) => choice.connection));

  return {
    names: collectReachableTools(
      collectHeldToolNames(
        run.tools,
        options.registry.toolNames,
        options.registry.serverIDs,
      ).held.filter((name) => !heldBack.has(name)),
      run.connectionPins,
      liveIDs,
    ),
    connections,
  };
}
