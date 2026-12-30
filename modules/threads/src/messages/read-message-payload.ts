import type { PayloadOpened, WiredRead } from '@heynixie/kernel';
import type { AnyMessageType } from '../types.ts';
import type { MessagePayload } from './parse-message-payload.ts';
import { pickRowPayload } from './pick-row-payload.ts';
import { pickTypedPayload } from './pick-typed-payload.ts';
import type { MessageRow } from './to-message.ts';

// Opens the source while the inbox read is in the same transaction, so erasure at the source
// reaches every inbox reference.
export async function readMessagePayload(
  wired: WiredRead,
  row: Pick<MessageRow, 'from_kind' | 'type' | 'thread_id'>,
  opened: PayloadOpened | undefined,
  types: ReadonlyMap<string, AnyMessageType>,
): Promise<MessagePayload | null> {
  const said = pickRowPayload(row, opened);

  if (said?.reference === undefined) {
    return pickTypedPayload(row, opened, types);
  }

  const type = types.get(row.type);

  const value: unknown = await type?.readValue?.(wired, {
    reference: said.reference,
    inboxID: row.thread_id,
  });

  const parsed = type?.value.safeParse(value);

  return value === null || parsed?.success !== true ? null : { ...said, value: parsed.data };
}
