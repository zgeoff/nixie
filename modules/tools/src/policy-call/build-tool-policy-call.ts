import type { Definitions, JSONObject } from '@heynixie/log/records';
import type {
  CallDestination,
  ConnectionScope,
  Effect,
  PolicyCall,
  RuleSource,
} from '@heynixie/policy/rules';
import { findToolPins } from '../connection/find-tool-pins';
import type { StepPolicyFrame, ToolRun } from '../types';

const defaultFrame: StepPolicyFrame = {
  context: 'task',
  definitionID: null,
  turnMessageSequence: null,
  onBehalfOf: [],
  sources: [],
  arrivedMails: [],
};

export interface ToolPolicyFacts {
  readonly tool: string;
  readonly input: JSONObject;
  readonly destinations: readonly CallDestination[];
  readonly definitions: Definitions;
  readonly at: number;

  // set by the tool, in place of the step's sources
  readonly sources?: readonly RuleSource[];

  // the effects the tool's prepare step added to the declared ones
  readonly effects?: readonly Effect[];
}

export function buildToolPolicyCall(run: ToolRun, facts: ToolPolicyFacts): PolicyCall {
  const frame = run.session?.policy ?? defaultFrame;

  return {
    tool: facts.tool,
    toolList: run.tools,
    context: frame.context,
    definitionID: frame.definitionID,
    ...(frame.definitionHash === undefined ? {} : { definitionHash: frame.definitionHash }),
    ...buildScopeField(run, facts),
    args: facts.input,
    destinations: facts.destinations,
    sources: facts.sources ?? frame.sources,
    at: facts.at,
    turnMessageSequence: frame.turnMessageSequence,
    onBehalfOf: frame.onBehalfOf,
    snapshot: facts.definitions.snapshotHash,
    ...(facts.effects === undefined ? {} : { effects: facts.effects }),
  };
}

function buildScopeField(run: ToolRun, facts: ToolPolicyFacts): { connections?: ConnectionScope } {
  const pins = run.connectionPins;

  if (pins === undefined) {
    return {};
  }

  const allowed = findToolPins(pins, facts.tool);
  const widened = collectWidenedPins(pins, facts.input['connections']);

  return {
    connections: {
      ...(allowed === undefined ? {} : { allowed }),
      ...(widened.length === 0 ? {} : { widened }),
    },
  };
}

// A call that defines a job carries the connections each listed tool is pinned to, as a map from
// the tool to short IDs. Each ID that the caller's own list does not allow that tool is wider than
// the caller.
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
