import type { ScriptedModelRequest } from '@heynixie/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';

type ScriptedBody = NonNullable<ScriptedModelRequest['body']>;

const logEntrySchema = z.looseObject({ eventID: z.string(), role: z.string() });
const logPageSchema = z.object({ entries: z.array(logEntrySchema) });

// The event ID of the first message of the user in the log page that a log.read result holds in the
// request, so a scripted memory write cites the message that came before it.
export function readOwnerEventID(body: ScriptedBody): string {
  for (const text of collectStrings(body.messages)) {
    const page = logPageSchema.safeParse(parseText(text));
    const owner = page.data?.entries.find((entry) => entry.role === 'owner');

    if (owner !== undefined) {
      return owner.eventID;
    }
  }

  invariant(false, 'the request holds no log page with a message of the user');
}

function collectStrings(value: unknown): string[] {
  if (typeof value === 'string') {
    return [value];
  }

  if (Array.isArray(value)) {
    return value.flatMap((item) => collectStrings(item));
  }

  if (typeof value === 'object' && value !== null) {
    return Object.values(value).flatMap((item) => collectStrings(item));
  }

  return [];
}

function parseText(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
