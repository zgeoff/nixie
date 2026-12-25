import type { SubjectRef } from '@heynixie/kernel';
import type { RuledAction } from '../types.ts';

export interface GrantedOperation {
  readonly operation: string;
  readonly effects: readonly string[];
}

interface ProbedGrant {
  // the subject the rules are for, the subject type of one of its runs, and the actor its runs act as
  readonly subject: SubjectRef;
  readonly runType: string;
  readonly actorID: string;
  readonly atMs: number;
}

// A run's action with no arguments and no places, so a rule that reads them shows as one that may
// still ask.
export function buildGrantProbe(grant: ProbedGrant, operation: GrantedOperation): RuledAction {
  return {
    operation: operation.operation,
    actorID: grant.actorID,
    effects: operation.effects,
    cause: [grant.subject, { type: grant.runType, id: '' }],
    impact: {
      changesData: true,
      undoable: false,
      widensAccess: false,
      destinations: [],
      contacts: [],
    },
    input: {},
    contentArgs: 'all',
    atMs: grant.atMs,
    zone: 'UTC',
  };
}
