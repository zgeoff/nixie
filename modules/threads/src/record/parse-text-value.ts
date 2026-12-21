import type { PayloadOpened } from '@heynixie/kernel';
import { text } from '../messages/own-types.ts';
import type { Text } from '../messages/types.ts';

// The words a text message holds, or null once they were erased.
export function parseTextValue(payload: PayloadOpened | undefined): Text | null {
  return payload?.kind === 'present'
    ? (text.value.safeParse(payload.payload['value']).data ?? null)
    : null;
}
