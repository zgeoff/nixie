import { expect, test } from 'bun:test';
import { readOpenErasures } from '@heynixie/log/erasure';
import { seedBegunConversationErasure } from './seed-begun-conversation-erasure';
import { startTestMemory } from './start-test-memory';

test('it leaves the conversation erasure open, with no finish', async () => {
  const memory = await startTestMemory();

  await seedBegunConversationErasure(memory.log, 'conversation');

  const open = await readOpenErasures(memory.log);

  expect(open.map((erasure) => erasure.started.kind)).toStrictEqual(['conversation']);
});
