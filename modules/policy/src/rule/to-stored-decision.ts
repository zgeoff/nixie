import type { Decision, DecisionInputs } from '@heynixie/log/records';
import type { ConnectionScope, DecisionDetail, PolicyCall } from '../types';

// The log keeps the first release's shape for `rule` and adds optional keys, so the release before
// still parses every record. The snapshot is the envelope's own hash, and the destinations sit in
// the record's erasable fields.
export function toStoredDecision(detail: DecisionDetail, call: PolicyCall): Decision {
  return {
    outcome: detail.outcome,
    stage: detail.stage,
    rule: detail.rule === null ? null : { id: detail.rule.id, revision: detail.rule.revision },
    ...(detail.rule === null || detail.rule.others.length === 0
      ? {}
      : { ruleOthers: [...detail.rule.others] }),
    ...(detail.cause === undefined ? {} : { cause: detail.cause }),
    ...(detail.conditionErrors === undefined
      ? {}
      : {
          conditionErrors: detail.conditionErrors.map((error) => ({
            ruleID: error.ruleID,
            revision: error.revision,
            code: error.code,
          })),
        }),
    ...(detail.defect === undefined ? {} : { defect: detail.defect }),
    ...(detail.destinations.length > 0
      ? { permissions: detail.destinations.map((entry) => entry.permission) }
      : {}),
    ...(detail.places === undefined
      ? {}
      : { places: detail.places.map((place) => ({ ...place })) }),
    ...(detail.consent === undefined
      ? {}
      : {
          consentCheck: {
            messageSequences: [...detail.consent.messageSequences],
            codeCheck: detail.consent.codeCheck,
            checker: detail.consent.checker,
          },
        }),
    ...(detail.fault === undefined ? {} : { fault: detail.fault }),
    ...(detail.lift === undefined ? {} : { lift: { ...detail.lift } }),
    inputs: {
      toolList: [...call.toolList],
      context: call.context,
      definitionID: call.definitionID,
      ...(call.definitionHash === undefined ? {} : { definitionHash: call.definitionHash }),
      ...(call.connections === undefined
        ? {}
        : { connections: toStoredConnections(call.connections) }),
      sources: [...call.sources],
      ...(call.entryGroup === undefined ? {} : { entryGroup: call.entryGroup }),
      ...(call.alwaysAsk === true ? { alwaysAsk: true } : {}),
      ...(call.canLift === false ? { canLift: false } : {}),
      ...(call.liftBudget === undefined ? {} : { liftBudget: call.liftBudget }),
      turnMessageSequence: call.turnMessageSequence,
      onBehalfOf: [...call.onBehalfOf],
      ...(call.effects === undefined ? {} : { effects: [...call.effects] }),
    },
  };
}

function toStoredConnections(scope: ConnectionScope): NonNullable<DecisionInputs['connections']> {
  return {
    ...(scope.allowed === undefined ? {} : { allowed: [...scope.allowed] }),
    ...(scope.widened === undefined
      ? {}
      : {
          widened: scope.widened.map((entry) => ({
            tool: entry.tool,
            connections: [...entry.connections],
          })),
        }),
  };
}
