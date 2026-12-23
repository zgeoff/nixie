import type { UnsentEntry } from '../../system/unsent/types.ts';
import { pickField } from '../../system/utils/pick-field.ts';

// The message that nixie made of one you wrote, or null while it has made none.
export function pickPostedMessageID(entry: UnsentEntry): string | null {
  const messageID = pickField(entry.value, 'messageID');

  return typeof messageID === 'string' ? messageID : null;
}
