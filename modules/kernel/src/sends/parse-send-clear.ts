import { parseStored } from '@heynixie/events';
import type { z } from 'zod';
import { sendClearSchemas } from './send-clear-schemas.ts';
import type { SendClears, SendEventKind } from './types.ts';

const readers: { readonly [Kind in SendEventKind]: z.ZodType<SendClears[Kind]> } = sendClearSchemas;

// The one reader of the clear fields of each send event.
export function parseSendClear<Kind extends SendEventKind>(
  kind: Kind,
  clear: unknown,
): SendClears[Kind] {
  return parseStored(kind, readers[kind], clear);
}
