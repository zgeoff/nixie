import invariant from 'tiny-invariant';
import { z } from 'zod';
import { collectToolResults } from './collect-tool-results.ts';
import type { ScriptedBody, ScriptedReply } from './types.ts';

// The model reads the user's newest message from the conversation's log, then saves the text and
// cites that message. A reply that carries `when` limits both steps to the turns it names.
export function buildMemoryReplies(
  text: string,
  when?: (body: ScriptedBody) => boolean,
): ScriptedReply[] {
  const filter = when === undefined ? {} : { when };

  return [
    {
      toolUse: {
        name: 'log_read',
        input: { threadID: 'conversation', include: ['user'], newestFirst: true, limit: 1 },
      },
      ...filter,
    },
    {
      toolUse: {
        name: 'memory_remember',
        input: (body: ScriptedBody) => ({
          text,
          subject: 'owner',
          gist: 'a scripted note',
          topic: 'verify',
          sourceIDs: [getUserMessageID(body)],
        }),
      },
      ...filter,
    },
  ];
}

const entrySchema = z.looseObject({ messageID: z.string(), who: z.string() });
const logSchema = z.looseObject({ entries: z.array(entrySchema) });

function getUserMessageID(body: ScriptedBody): string {
  const result = collectToolResults(body, 'log_read').at(-1);
  const read = logSchema.safeParse(result?.value).data;
  const messageID = read?.entries.find((entry) => entry.who === 'user')?.messageID;

  invariant(messageID !== undefined, 'the result of the log read holds no message of the user');

  return messageID;
}
