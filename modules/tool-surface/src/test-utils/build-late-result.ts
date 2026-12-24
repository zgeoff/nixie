import type { ActionID, ActionResult, QuestionID } from '@heynixie/kernel';
import type { SendID } from '@heynixie/kernel/test-utils';
import { toTagged } from '@zgeoff/std';

type ResultKinds = {
  readonly [Kind in ActionResult['kind']]: Extract<ActionResult, { kind: Kind }>;
};

const actionID = toTagged<ActionID>('a-1');
const subject = { type: 'garden.bed', id: 'b-1' };

const RESULTS: ResultKinds = {
  done: { kind: 'done', actionID, value: null },
  refused: { kind: 'refused', actionID, refusal: null },
  denied: { kind: 'denied', actionID, reason: { text: 'a rule', credits: [] } },
  rejected: { kind: 'rejected', actionID, byActorID: 'owner' },
  asked: { kind: 'asked', actionID, questionID: toTagged<QuestionID>('q-1'), shortID: 'q7' },
  withdrawn: { kind: 'withdrawn', actionID, by: { kind: 'stop', cause: subject } },
  expired: { kind: 'expired', actionID, source: 'policy' },
  sending: { kind: 'sending', actionID, sendID: toTagged<SendID>('s-1') },
  sent: { kind: 'sent', actionID, outcome: { kind: 'failed', reason: 'frost' } },
  invalid: { kind: 'invalid', issues: [] },
  unreachable: { kind: 'unreachable', operation: 'garden.prune' },
  revoked: { kind: 'revoked', cause: subject },
  failed: { kind: 'failed', actionID, reason: 'frost' },
  stopped: { kind: 'stopped', hasBegun: false },
  diverged: { kind: 'diverged', operation: 'garden.prune', once: 't-1' },
};

// One result of each kind, for a test that cares only which kind it is.
export function buildLateResult<Kind extends ActionResult['kind']>(kind: Kind): ResultKinds[Kind] {
  return RESULTS[kind];
}
