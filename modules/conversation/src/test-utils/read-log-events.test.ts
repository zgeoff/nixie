import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { conversation } from '../conversation.ts';
import { readLogEvents } from './read-log-events.ts';

async function setupTest() {
  const inbox = conversation();

  const testHost = await startTestHost({ features: [inbox.feature], startMs: 1_800_000_000_000 });

  return { owner: testHost.capability(), readEvents: () => readLogEvents(testHost.store) };
}

test('it reads the envelope of each event in the log, oldest first', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('conversation.post', { text: 'Morning' });
  await ctx.owner.act('conversation.post', { text: 'Lunch at one' });

  const events = await ctx.readEvents();

  expect(events.map((event) => event.kind)).toStrictEqual([
    'kernel.action-started',
    'kernel.action-ruled',
    'kernel.action-ruled',
    'conversation.posted',
    'kernel.action-described',
    'kernel.action-settled',
    'kernel.action-started',
    'kernel.action-ruled',
    'kernel.action-ruled',
    'conversation.posted',
    'kernel.action-described',
    'kernel.action-settled',
  ]);
});
