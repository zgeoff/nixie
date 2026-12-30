import type { AppClient } from './app-client.ts';
import type { FollowedEvent } from './types.ts';

export interface SeenRecords {
  sequence: number;

  // the inbox of each agent that ever took part in the conversation
  readonly inboxIDs: Set<string>;
}

// Each event of the conversation and of the agents in it, in the order nixie wrote them, after the
// last one seen. An inbox holds a copy of each message, so only the public ones are written. The live
// stream carries no message text, so the text comes from a read of the conversation.
export async function writeRecordLines(
  app: Pick<AppClient, 'followEvents' | 'readMessageText'>,
  signal: AbortSignal,
  seen: SeenRecords,
  onLine: (line: string) => void,
): Promise<void> {
  for await (const event of app.followEvents(seen.sequence, signal)) {
    if (event.threadID === 'conversation' && event.inboxID !== null) {
      seen.inboxIDs.add(event.inboxID);
    }

    if (isOfConversation(event, seen) && event.subject.type !== 'threads.message') {
      const text = isPublicMessage(event)
        ? await app.readMessageText(event.subject.id)
        : event.note;

      const line = {
        event: 'record',
        sequence: event.sequence,
        kind: event.kind,
        text,
      };

      onLine(JSON.stringify(line));
    }

    seen.sequence = event.sequence;
  }
}

function isOfConversation(event: FollowedEvent, seen: SeenRecords): boolean {
  return (
    event.threadID !== null &&
    (event.threadID === 'conversation' || seen.inboxIDs.has(event.threadID))
  );
}

function isPublicMessage(event: FollowedEvent): boolean {
  return event.kind === 'conversation.message-posted';
}
