import { expect, test } from 'bun:test';
import { startComputerHost } from '../test-utils/start-computer-host.ts';

test('it loads the page again in its tab, and gives what it says now', async () => {
  const ctx = await startComputerHost();

  ctx.desktop.web.set('https://tide.example/', { text: 'the order is packed' });

  await ctx.assistant.act('computer.browser-open', { url: 'https://tide.example/' });

  ctx.desktop.web.set('https://tide.example/', { text: 'the order is sent' });

  const loaded = await ctx.assistant.act('computer.browser-reload', { tabID: 't1' });

  expect(loaded).toMatchObject({
    kind: 'done',
    value: { tabID: 't1', text: 'the order is sent' },
  });

  expect(ctx.desktop.tabs.get('t1')?.page).toBe(2);
});
