import { expect, test } from 'bun:test';
import type { StreamClient } from '@wringer/stream';
import { readConversationTurn } from './read-conversation-turn.ts';

function setupTest(lines: string[]) {
  const client: Pick<StreamClient, 'read'> = {
    read: () =>
      Promise.resolve({
        name: 'app',
        records: lines.map((line) => ({ at: '2026-01-01T00:00:00.000Z', line })),
        more: false,
        cursor: 0,
      }),
  };

  return { client };
}

test('it returns no records when the stream printed none since `use`', async () => {
  const ctx = setupTest([]);

  const read = await readConversationTurn(ctx.client);

  expect(read).toStrictEqual({ records: [] });
});
