import type { ScriptedModelRequest } from '@heynixie/testing';
import { readOwnerEventID } from './read-owner-event-id';

type ScriptedBody = NonNullable<ScriptedModelRequest['body']>;

// The model reads the conversation's log, then saves the text and cites the message of the user
// that the read returned. A reply that carries `when` limits both steps to the turns it names.
export function buildMemoryReplies(text: string, when?: (body: ScriptedBody) => boolean) {
  const filter = when === undefined ? {} : { when };

  return [
    {
      toolUse: { name: 'mcp__nixie__log_read', input: { thread: 'conversation' } },
      ...filter,
    },
    {
      toolUse: {
        name: 'mcp__nixie__memory_remember',
        input: (body: ScriptedBody) => ({
          text,
          gist: 'a scripted note',
          topic: 'verify',
          eventIDs: [readOwnerEventID(body)],
        }),
      },
      ...filter,
    },
  ];
}
