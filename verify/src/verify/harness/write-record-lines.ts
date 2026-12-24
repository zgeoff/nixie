import type { AppClient } from './app-client.ts';
import type { FollowedEvent } from './types.ts';

export interface SeenRecords {
  sequence: number;

  // every event but the kernel's own, oldest first
  readonly events: FollowedEvent[];
}

// Each event on the conversation's thread, in the order nixie wrote them, after the last one seen.
// The live stream carries no message text, so the text comes from a read of the conversation.
export async function writeRecordLines(
  app: AppClient,
  signal: AbortSignal,
  seen: SeenRecords,
  onLine: (line: string) => void,
): Promise<void> {
  for await (const event of app.followEvents(seen.sequence, signal)) {
    // every read of a page writes kernel events, which would bury the turn
    if (!event.kind.startsWith('kernel.')) {
      seen.events.push(event);
    }

    if (event.threadID === 'conversation') {
      const text = isMessage(event) ? await app.readMessageText(event.subject.id) : event.note;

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

function isMessage(event: FollowedEvent): boolean {
  return event.subject.type === 'threads.message';
}
