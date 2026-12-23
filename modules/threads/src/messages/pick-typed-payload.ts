import type { PayloadOpened } from '@heynixie/kernel';
import type { AnyMessageType } from '../types.ts';
import type { MessagePayload } from './parse-message-payload.ts';
import { pickRowPayload } from './pick-row-payload.ts';
import type { MessageRow } from './to-message.ts';

// What the message of a row says, with its value read by the schema of the type that declared it, or
// null when no reader takes it. A value whose feature is gone comes as it was stored.
export function pickTypedPayload(
  row: Pick<MessageRow, 'from_kind' | 'type'>,
  opened: PayloadOpened | undefined,
  types: ReadonlyMap<string, AnyMessageType>,
): MessagePayload | null {
  const said = pickRowPayload(row, opened);
  const type = types.get(row.type);

  if (said === null || type === undefined) {
    return said;
  }

  const value = type.value.safeParse(said.value);

  return value.success ? { ...said, value: value.data } : null;
}
