import { UnreadableEventError, parseStored } from '@heynixie/kernel';
import type { z } from 'zod';
import type { ScreensRead } from '../types.ts';

// The sealed words of one event, or null once they were forgotten or can't be read.
export async function readWords<Words>(
  tx: ScreensRead,
  schema: z.ZodType<Words>,
  eventID: string | null,
): Promise<Words | null> {
  if (eventID === null) {
    return null;
  }

  const opened = await tx.readPayload(eventID);

  if (opened.kind !== 'present') {
    return null;
  }

  try {
    return parseStored('screens', schema, opened.payload);
  } catch (error) {
    if (error instanceof UnreadableEventError) {
      return null;
    }

    throw error;
  }
}
