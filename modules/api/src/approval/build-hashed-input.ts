import type { ContractInputs } from '@heynixie/contract';
import type { JSONObject } from '@heynixie/log/records';

type ApprovalAnswer = ContractInputs['approvals']['answerProposal'];

// Mark known and mail fields join only when set, and the old memory edit fields keep their unset values,
// so an answer hashes as it did before. The note is a flag, as a hash of free text confirms a guess.
// A mail edit joins as its text, so another edit never settles as the first.
export function buildHashedInput(answer: ApprovalAnswer): JSONObject {
  return {
    proposalID: answer.proposalID,
    actionHash: answer.actionHash,
    choice: answer.choice,
    ruleHash: answer.ruleHash ?? null,
    ...(answer.markKnown === undefined ? {} : { markKnown: answer.markKnown }),
    ...(answer.placeHash === undefined ? {} : { placeHash: answer.placeHash }),
    ...(answer.tickedPlaces === undefined ? {} : { tickedPlaces: answer.tickedPlaces }),
    deferUntil: answer.deferUntil?.toISOString() ?? null,
    hasNote: answer.note !== undefined,
    isEdited: false,
    revisionOf: null,
    ignoreCloseMatch: null,
    ...(answer.mail === undefined
      ? {}
      : {
          mailSubject: answer.mail.subject ?? null,
          mailText: answer.mail.text ?? null,
        }),
  };
}
