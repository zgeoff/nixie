import { getUserMessageID } from './get-user-message-id.ts';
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
