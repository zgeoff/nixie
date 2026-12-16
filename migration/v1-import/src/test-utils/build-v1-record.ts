import type { V1Record } from '../types.ts';

// A v1 `records` row with neutral defaults: an unsealed record on the conversation thread.
export function buildV1Record(overrides: Partial<V1Record> & Pick<V1Record, 'sequence'>): V1Record {
  return {
    recordedAtMs: overrides.sequence * 1000,
    kind: 'model.reply',
    thread: 'conversation',
    stepKey: null,
    parent: null,
    contentSource: null,
    decision: null,
    promptCause: null,
    snapshotHash: '0'.repeat(64),
    personaVersion: null,
    jobVersion: null,
    proposalID: null,
    approvalID: null,
    actionHash: null,
    payload: '{}',
    keyID: null,
    sealed: null,
    ...overrides,
  };
}
