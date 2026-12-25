import { expect, test } from 'bun:test';
import { startEntryHost } from '../test-utils/start-entry-host.ts';

function setupTest() {
  return startEntryHost({ vault: { failedPagesKept: 2 } });
}

test('it keeps the newest pages, as many as the settings say', async () => {
  const ctx = await setupTest();

  ctx.pages.show({ viewID: 'vue_1', fields: [], text: 'Sign in at the shop' });

  const input = { viewID: 'vue_1', kind: 'password', savePage: true } as const;

  await ctx.you.act('vault.inspect', input);
  await ctx.you.act('vault.inspect', input);
  await ctx.you.act('vault.inspect', input);

  const before = await ctx.countKeptPages();

  await ctx.testHost.runWorker('vault.drop-old-pages');

  const after = await ctx.countKeptPages();

  expect({ before, after }).toStrictEqual({ before: 3, after: 2 });
});
