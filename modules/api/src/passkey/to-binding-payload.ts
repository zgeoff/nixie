import type { JSONObject } from '@heynixie/log/records';
import type { ChallengeFor } from './challenge-for';

// A binding as a log payload and as one canonical form: a fixed key order and no missing keys.
export function toBindingPayload(binding: ChallengeFor): JSONObject {
  if (binding.kind === 'client_lock') {
    return {
      kind: binding.kind,
      generation: binding.generation,
      operation: binding.operation,
      idleMs: binding.idleMs,
    };
  }

  if (binding.kind === 'answer') {
    return {
      kind: binding.kind,
      proposalID: binding.proposalID,
      actionHash: binding.actionHash,
      choice: binding.choice,
      ruleHash: binding.ruleHash ?? null,
      ...(binding.markKnown === undefined ? {} : { markKnown: binding.markKnown }),
      ...(binding.placeHash === undefined ? {} : { placeHash: binding.placeHash }),
      ...(binding.tickedPlaces === undefined ? {} : { tickedPlaces: binding.tickedPlaces }),
    };
  }

  if (binding.kind === 'unknown_outcome') {
    return { kind: binding.kind, actionID: binding.actionID, choice: binding.choice };
  }

  if (binding.kind === 'place') {
    return {
      kind: binding.kind,
      action: binding.action,
      target: binding.target,
      trust: binding.trust ?? null,
    };
  }

  if (binding.kind === 'admin') {
    return { kind: binding.kind, action: binding.action, target: binding.target };
  }

  if (binding.kind === 'vault_write') {
    return { kind: binding.kind, op: binding.op, digest: binding.digest };
  }

  if (binding.kind === 'locked_answer') {
    return {
      kind: binding.kind,
      account: binding.account ?? null,
      op: binding.op,
      digest: binding.digest ?? null,
      ...(binding.proposalID === undefined ? {} : { proposalID: binding.proposalID }),
      ...(binding.actionHash === undefined ? {} : { actionHash: binding.actionHash }),
      ...(binding.actionID === undefined ? {} : { actionID: binding.actionID }),
      ...(binding.lockKey === undefined ? {} : { lockKey: binding.lockKey }),
      ...(binding.recoveryKeyID === undefined ? {} : { recoveryKeyID: binding.recoveryKeyID }),
    };
  }

  if (binding.kind === 'revoke') {
    return { kind: binding.kind, passkeyID: binding.passkeyID };
  }

  return {
    kind: binding.kind,
    ...(binding.lockKey === undefined ? {} : { lockKey: binding.lockKey }),
  };
}

// A binding as the permanent audit payload. The text of a place that an add submits is personal data
// that a later forget has to reach, so the audit record leaves it out.
export function toAuditBindingPayload(binding: ChallengeFor): JSONObject {
  if (binding.kind === 'place' && binding.action === 'add') {
    return { kind: binding.kind, action: binding.action, trust: binding.trust ?? null };
  }

  return toBindingPayload(binding);
}
