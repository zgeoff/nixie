import type { PayloadOpened } from '@heynixie/kernel';
import { text } from '../messages/own-types.ts';
import { parseRowPayload } from '../messages/parse-row-payload.ts';
import { pickPastedSpans } from '../messages/pick-pasted-spans.ts';
import type { MessageRow } from '../messages/to-message.ts';
import type { Text } from '../messages/types.ts';

// The words a message holds, or null once they were erased or when a typed value holds none. Spans
// that can't be placed drop here as a delivery drops them, whatever wrote the event, so one character
// never carries more spans than a page holds.
export function parseTextValue(
  row: Pick<MessageRow, 'from_kind' | 'type'>,
  opened: PayloadOpened | undefined,
): Text | null {
  const value = text.value.safeParse(parseRowPayload(row, opened)?.value).data;

  if (value === undefined) {
    return null;
  }

  return value.pasted === undefined
    ? value
    : { ...value, pasted: pickPastedSpans(value.text, value.pasted) };
}
