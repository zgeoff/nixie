import type { StreamClient } from '@wringer/stream';
import type { ConversationRecord } from './collect-conversation-records.ts';
import { collectConversationRecords } from './collect-conversation-records.ts';

// Reads the records the harness printed since `use` last marked the stream. It checks no value: an
// agent finds the owner's message and the reply its check made in the list.
export async function readConversationTurn(
  client: Pick<StreamClient, 'read'>,
): Promise<{ records: ConversationRecord[] }> {
  const lines = await readStreamLines(client);

  return { records: collectConversationRecords(lines) };
}

async function readStreamLines(client: Pick<StreamClient, 'read'>): Promise<string[]> {
  const lines: string[] = [];
  const cursor: { from: number | undefined } = { from: undefined };

  for (;;) {
    const slice = await client.read({
      name: 'app',
      ...(cursor.from === undefined ? {} : { from: cursor.from }),
    });

    lines.push(...slice.records.map((record) => record.line));

    if (!slice.more) {
      return lines;
    }

    cursor.from = slice.cursor;
  }
}
