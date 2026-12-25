import invariant from 'tiny-invariant';
import { z } from 'zod';
import { collectToolResults } from './collect-tool-results.ts';
import type { ScriptedBody } from './types.ts';

const entrySchema = z.looseObject({ messageID: z.string(), who: z.string() });
const logSchema = z.looseObject({ entries: z.array(entrySchema) });

// The user's newest message, as the last read of the log in the request shows it.
export function getUserMessageID(body: ScriptedBody): string {
  const result = collectToolResults(body, 'log_read').at(-1);
  const read = logSchema.safeParse(result?.value).data;
  const messageID = read?.entries.find((entry) => entry.who === 'user')?.messageID;

  invariant(messageID !== undefined, 'the result of the log read holds no message of the user');

  return messageID;
}
