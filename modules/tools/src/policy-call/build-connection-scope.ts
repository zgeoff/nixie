import type { JSONObject } from '@heynixie/log/records';
import type { ConnectionScope } from '@heynixie/policy/rules';
import { findToolPins } from '../connection/find-tool-pins';
import type { ToolRun } from '../types';

export interface ConnectionScopeFacts {
  readonly tool: string;
  readonly input: JSONObject;

  // true for a tool whose `connections` input maps each connector tool to the connections that a
  // saved job pins it to
  readonly isJobDefiner: boolean;
}

// What the run's tool list allows the call's connection, or undefined for a run with no pins.
export function buildConnectionScope(
  run: ToolRun,
  facts: ConnectionScopeFacts,
): ConnectionScope | undefined {
  const pins = run.connectionPins;

  if (pins === undefined) {
    return undefined;
  }

  const allowed = findToolPins(pins, facts.tool);
  const widened = facts.isJobDefiner ? collectWidenedPins(pins, facts.input['connections']) : [];

  return {
    ...(allowed === undefined ? {} : { allowed }),
    ...(widened.length === 0 ? {} : { widened }),
  };
}

// Each ID that the caller's own list does not allow a tool is wider than the caller.
function collectWidenedPins(
  pins: NonNullable<ToolRun['connectionPins']>,
  given: unknown,
): NonNullable<ConnectionScope['widened']> {
  if (typeof given !== 'object' || given === null || Array.isArray(given)) {
    return [];
  }

  return Object.entries(given).flatMap(([tool, ids]) => {
    const allowed = findToolPins(pins, tool);

    if (allowed === undefined || !Array.isArray(ids)) {
      return [];
    }

    const extra = ids.filter((id): id is string => typeof id === 'string' && !allowed.includes(id));

    return extra.length === 0 ? [] : [{ tool, connections: extra }];
  });
}
