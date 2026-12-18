import { expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pickDoneValue } from './test-utils/pick-done-value.ts';
import { startConversationHost } from './test-utils/start-conversation-host.ts';

function setupTest() {
  return startConversationHost();
}

test('it names no particular sender or feature in its source', () => {
  const sources = readdirSync(import.meta.dir, { recursive: true, encoding: 'utf8' }).filter(
    (file) => file.endsWith('.ts') && !file.endsWith('.test.ts') && !file.startsWith('test-utils/'),
  );

  expect(sources).toContain('home/build-home-uses.ts');

  expect(sources.map((file) => readFileSync(join(import.meta.dir, file), 'utf8'))).toSatisfyAll(
    (text: string) => !/reminder|schedul|notebook|garden|task|\bv1\b/iu.test(text),
  );
});

test('it tells when the user last wrote, whoever else wrote since and whatever was forgotten', async () => {
  const ctx = await setupTest();
  const before = await ctx.readLastUserMessageAtMs();
  const posted = await ctx.owner().act('conversation.post', { text: 'Morning' });

  ctx.clock.advance(60_000);

  await ctx.helper().act('conversation.post', { text: 'Hello from the helper' });
  await ctx.owner().act('garden.send', { noteID: 'n-1' });
  await ctx.owner().act('conversation.forget', { messageID: pickDoneValue(posted).messageID });

  const after = await ctx.readLastUserMessageAtMs();

  expect([before, after]).toStrictEqual([null, 1_800_000_000_000]);
});
