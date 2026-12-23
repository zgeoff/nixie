import { SILENT_END_NAME } from '../constants.ts';
import type { LoopRecord } from '../state/types.ts';

// A turn that only woke, whose one answer is the silent end with no text, leaves the model's
// transcript, so a quiet wake adds nothing to the next request. Its records stay for the owner.
export function isOmittedTurn(records: readonly LoopRecord[], turnID: string): boolean {
  const turn = records.filter((record) => 'turnID' in record && record.turnID === turnID);
  const inputs = turn.filter((record) => record.kind === 'input');
  const messages = turn.filter((record) => record.kind === 'message');
  const [message] = messages;

  return (
    inputs.length > 0 &&
    inputs.every((record) => record.wake) &&
    messages.length === 1 &&
    message?.reply === null &&
    message.toolUses.length === 1 &&
    message.toolUses[0]?.name === SILENT_END_NAME
  );
}
