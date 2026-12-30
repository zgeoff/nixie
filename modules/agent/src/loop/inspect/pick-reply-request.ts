import type { LoopRecord } from '../state/types.ts';
import type { ReplyReference, RequestReference } from './types.ts';

export function pickReplyRequest(
  records: readonly LoopRecord[],
  reference: ReplyReference,
): RequestReference | null {
  if (reference.kind === 'request') {
    return reference;
  }

  const ran =
    reference.kind === 'action'
      ? records.findLast(
          (record) => record.kind === 'tool-use-ended' && record.actionID === reference.actionID,
        )
      : undefined;

  const answer = records.findLast(
    (record) =>
      record.kind === 'message' &&
      (reference.kind === 'message'
        ? record.reply?.id === reference.messageID
        : ran?.kind === 'tool-use-ended' &&
          record.turnID === ran.turnID &&
          record.seq < ran.seq &&
          record.toolUses.some((use) => use.id === ran.toolUseID)),
  );

  return answer?.kind === 'message' ? { requestID: answer.requestID, turnID: answer.turnID } : null;
}
