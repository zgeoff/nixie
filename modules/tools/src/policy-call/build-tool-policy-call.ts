import type { Definitions, JSONObject } from '@heynixie/log/records';
import type {
  CallDestination,
  ConnectionScope,
  Effect,
  PolicyCall,
  RuleSource,
} from '@heynixie/policy/rules';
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

  // what the run's tool list allows the call's connection
  readonly connections?: ConnectionScope;

  // the group of the vault entry the call names
  readonly entryGroup?: string | null;

  // the call asks whatever a rule says
  readonly alwaysAsk?: boolean;

  // false for a call that no lift may pass
  readonly canLift?: boolean;

  // the only budget a lift may name for the call
  readonly liftBudget?: string;
}

export function buildToolPolicyCall(run: ToolRun, facts: ToolPolicyFacts): PolicyCall {
  const frame = run.session?.policy ?? defaultFrame;

  return {
    tool: facts.tool,
    toolList: run.tools,
    context: frame.context,
    definitionID: frame.definitionID,
    ...(frame.definitionHash === undefined ? {} : { definitionHash: frame.definitionHash }),
    ...(facts.connections === undefined ? {} : { connections: facts.connections }),
    args: facts.input,
    destinations: facts.destinations,
    sources: facts.sources ?? frame.sources,
    at: facts.at,
    turnMessageSequence: frame.turnMessageSequence,
    onBehalfOf: frame.onBehalfOf,
    snapshot: facts.definitions.snapshotHash,
    ...(facts.effects === undefined ? {} : { effects: facts.effects }),
    ...(facts.entryGroup === undefined ? {} : { entryGroup: facts.entryGroup }),
    ...(facts.alwaysAsk === true ? { alwaysAsk: true } : {}),
    ...(facts.canLift === false ? { canLift: false } : {}),
    ...(facts.liftBudget === undefined ? {} : { liftBudget: facts.liftBudget }),
  };
}
