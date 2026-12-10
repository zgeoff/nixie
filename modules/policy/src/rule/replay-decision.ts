import type { Decision, JSONObject } from '@heynixie/log/records';
import type { CallDestination, Effect, PolicyDecision } from '../types';
import { effectNames } from '../utils/effect-names';
import type { DecisionPointOptions } from './make-decision-point';
import { makeDecisionPoint } from './make-decision-point';

export type ReplayOptions = Pick<
  DecisionPointOptions,
  'findDeclaration' | 'readTaskDestinations' | 'readInputs'
>;

// What a tool_called record holds: the call's input and destinations, the decision it stored and
// the snapshot its envelope names.
export interface ReplayRecord {
  readonly tool: string;
  readonly input: JSONObject;
  readonly destinations: readonly CallDestination[];
  readonly decision: Decision;
  readonly snapshot: string;
  readonly at: number;
}

// Runs every stage again from the record. A record from before the consent checker went, and a
// record whose stages now end elsewhere, such as a reply that no rule covers since the upgrade or
// a call that a place let through, replay as the decision they recorded. A record from before the full decision point has no replay.
export async function replayDecision(
  options: ReplayOptions,
  record: ReplayRecord,
): Promise<PolicyDecision | null> {
  const inputs = record.decision.inputs;

  // today's rules hold no lift, so a decision that one allowed has no replay
  if (inputs === undefined || record.decision.lift !== undefined) {
    return null;
  }

  if (record.decision.consentCheck !== undefined) {
    return buildRecordedDecision(record);
  }

  const decide = makeDecisionPoint(options);

  const replayed = await decide({
    tool: record.tool,
    toolList: inputs.toolList,
    context: inputs.context,
    definitionID: inputs.definitionID,
    ...(inputs.definitionHash === undefined ? {} : { definitionHash: inputs.definitionHash }),
    ...(inputs.connections === undefined ? {} : { connections: inputs.connections }),
    args: record.input,
    destinations: record.destinations,
    sources: inputs.sources,
    ...(inputs.entryGroup === undefined ? {} : { entryGroup: inputs.entryGroup }),
    ...(inputs.alwaysAsk === true ? { alwaysAsk: true } : {}),
    at: record.at,
    ...(inputs.effects === undefined ? {} : { effects: inputs.effects.filter(isEffect) }),
    turnMessageSequence: inputs.turnMessageSequence,
    onBehalfOf: inputs.onBehalfOf,
    snapshot: record.snapshot,
  });

  const isSame =
    replayed.decision.outcome === record.decision.outcome &&
    replayed.decision.stage === record.decision.stage &&
    replayed.decision.cause === record.decision.cause;

  return isSame ? replayed : buildRecordedDecision(record);
}

const stages = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

// A record of the stage that gave permission to a destination holds the cause outside_steering,
// which no stage gives now, so such a record replays with no cause.
const askCauses = ['always_ask', 'ask_rule', 'no_rule', 'condition_error'] as const;

// The decision a record stored, with the destinations the call named.
function buildRecordedDecision(record: ReplayRecord): PolicyDecision | null {
  const stage = stages.find((candidate) => candidate === record.decision.stage);
  const cause = askCauses.find((candidate) => candidate === record.decision.cause);

  if (stage === undefined) {
    return null;
  }

  return {
    decision: {
      outcome: record.decision.outcome,
      stage,
      rule:
        record.decision.rule === null
          ? null
          : { ...record.decision.rule, others: record.decision.ruleOthers ?? [] },
      ...(cause === undefined ? {} : { cause }),
      destinations: record.destinations.map((destination) => ({ value: destination.value })),
      snapshot: record.snapshot,
    },
    sentence: null,
  };
}

function isEffect(name: string): name is Effect {
  return effectNames.some((effect) => effect === name);
}
