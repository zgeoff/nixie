import type { ContractInputs } from '@heynixie/contract';
import type { JSONObject } from '@heynixie/log/records';

type ApprovalAnswer = ContractInputs['approvals']['answerProposal'];

// The trust and mail fields join the hash only when set, so an answer that carries none hashes as it
// did before they existed. The note and a memory edit count as flags, because a hash of free text
// alone confirms a guess. A mail edit joins as its text, so another edit never settles as the first.
export function buildHashedInput(answer: ApprovalAnswer): JSONObject {
  return {
    proposalID: answer.proposalID,
    actionHash: answer.actionHash,
    choice: answer.choice,
    ruleHash: answer.ruleHash ?? null,
    ...(answer.trust === undefined ? {} : { trust: answer.trust }),
    ...(answer.placeHash === undefined ? {} : { placeHash: answer.placeHash }),
    ...(answer.tickedPlaces === undefined ? {} : { tickedPlaces: answer.tickedPlaces }),
    deferUntil: answer.deferUntil?.toISOString() ?? null,
    hasNote: answer.note !== undefined,
    isEdited: answer.memory?.editedText !== undefined,
    revisionOf: answer.memory?.revisionOf?.itemID ?? null,
    ignoreCloseMatch: answer.memory?.ignoreCloseMatch ?? null,
    ...(answer.mail === undefined
      ? {}
      : {
          mailSubject: answer.mail.subject ?? null,
          mailText: answer.mail.text ?? null,
        }),
  };
}
