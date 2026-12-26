import { onlySendPlace } from './constants.ts';
import type { SendRow } from './types.ts';

// The key a provider sees: the action's ID, the send's place among that action's sends, and how often
// the provider plainly refused, because it may replay a refusal under the old key. An attempt that
// may have gone keeps its key, after a restore too.
export function buildSendKey(
  row: Pick<SendRow, 'action_id' | 'refused_keys' | 'send_key'>,
): string {
  if (row.send_key !== null) {
    return row.send_key;
  }

  const key = `${row.action_id}.${String(onlySendPlace)}`;

  return row.refused_keys === 0 ? key : `${key}.${String(row.refused_keys)}`;
}
