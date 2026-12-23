import type { ConnectionChoice, ToolCallOptions } from '../call-record/tool-call-options';
import { collectReachableTools } from '../connection/collect-reachable-tools';
import { toolSearchName } from '../search/constants';
import { collectCaseDistinctNames } from '../tool-name/collect-case-distinct-names';
import { collectHeldToolNames } from '../tool-name/collect-held-tool-names';
import type { ToolRun } from '../types';

export interface LiveTools {
  readonly names: readonly string[];
  readonly serverIDs: readonly string[];

  // the connections that are not forgotten, or null when nixie reads no connection scope
  readonly connections: readonly ConnectionChoice[] | null;
}

// The run's tools now: each listed name resolved against the registry as it stands, less those held
// back and each name another equals apart from case. A call's scope check reads the same names, so
// a tool exposed after the run starts is in both, and one dropped for its case is refused as unknown.
export async function readLiveTools(
  run: Pick<ToolRun, 'tools' | 'connectionPins'>,
  options: Pick<ToolCallOptions, 'registry' | 'readConnectionScope'>,
): Promise<LiveTools> {
  const scope = await options.readConnectionScope?.();

  const heldBack = new Set(scope?.heldBack);

  const connections = scope?.connections ?? null;

  const liveIDs =
    connections === null ? null : new Set(connections.map((choice) => choice.connection));

  const serverIDs = options.registry.serverIDs;
  const held = collectHeldToolNames(run.tools, options.registry.toolNames, serverIDs).held;

  // the loop step adds the search tool itself, so no other harness lists it
  const listed = held.filter((name) => !heldBack.has(name) && name !== toolSearchName);

  return {
    names: collectCaseDistinctNames(collectReachableTools(listed, run.connectionPins, liveIDs)),
    connections,
    serverIDs,
  };
}
