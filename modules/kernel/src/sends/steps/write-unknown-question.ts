import { toTagged } from '@zgeoff/std';
import type { KernelWriteTx } from '../../kernel-parts.ts';
import type { ActionID, SendID } from '../../types.ts';
import { unknownSendChoices } from '../constants.ts';
import { parseSendUses } from '../parse-send-uses.ts';
import type { SendRow, SendsDeps, UnknownReason } from '../types.ts';
import { readQuestionCard } from './read-question-card.ts';
import { readSendChecks } from './read-send-checks.ts';

// Asks the owner whether the send happened, with the words the action has now. A withdrawn question
// about an unknown send is asked again this way, since the send may have happened whatever changed.
export async function writeUnknownQuestion(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  row: SendRow,
  why: UnknownReason,
): Promise<void> {
  const actionID = toTagged<ActionID>(row.action_id);

  const checks = await readSendChecks(ktx, deps.context.log, row.send_id);
  const card = await readQuestionCard(ktx, deps, actionID);

  await deps.parts().questions.raise(ktx, {
    actionID,
    reason: {
      kind: 'unknown-send',
      sendID: toTagged<SendID>(row.send_id),
      attempts: row.attempts,
      why,
      probes: checks.probes,
    },
    choices: unknownSendChoices,
    description: card.description,
    expiry: { operationAtMs: null, policyAtMs: null },
    uses: parseSendUses(row),
    copies: card.reads,
  });
}
