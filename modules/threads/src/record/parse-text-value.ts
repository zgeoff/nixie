import type { PayloadOpened } from '@heynixie/kernel';
import { text } from '../messages/own-types.ts';
import { pickPastedSpans } from '../messages/pick-pasted-spans.ts';
import type { Text } from '../messages/types.ts';

// The words a text message holds, or null once they were erased. Spans that can't be placed drop
// here as a delivery drops them, whatever wrote the event, so one character never carries more
// spans than a page holds.
export function parseTextValue(payload: PayloadOpened | undefined): Text | null {
  const value =
    payload?.kind === 'present' ? text.value.safeParse(payload.payload['value']).data : undefined;

  if (value === undefined) {
    return null;
  }

  return value.pasted === undefined
    ? value
    : { ...value, pasted: pickPastedSpans(value.text, value.pasted) };
}
