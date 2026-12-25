import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startComputerHost } from '../test-utils/start-computer-host.ts';

async function setupTest() {
  const host = await startComputerHost();

  host.desktop.web.set('https://tide.example/', { title: 'Tides', text: 'high at six' });

  const opened = await host.assistant.act('computer.browser-open', {
    url: 'https://tide.example/',
  });

  invariant(opened.kind === 'done', 'the page opens');

  return { ...host, viewID: opened.value.viewID };
}

test('it reads what the page shows now, without loading it again', async () => {
  const ctx = await setupTest();

  ctx.desktop.web.set('https://tide.example/', { title: 'Tides', text: 'low at noon' });

  const read = await ctx.assistant.act('computer.browser-read', { tabID: 't1' });

  expect(read).toMatchObject({ kind: 'done', value: { tabID: 't1', text: 'low at noon' } });
  expect(ctx.desktop.tabs.get('t1')?.page).toBe(1);
});

test('it says that a tab is gone because the computer slept, and to open the page again', async () => {
  const ctx = await setupTest();

  ctx.desktop.end();

  const read = await ctx.assistant.act('computer.browser-read', { tabID: 't1' });

  expect(read).toMatchObject({
    kind: 'refused',
    refusal: {
      kind: 'tab-closed',
      message:
        'The tab is closed: somebody closed it, the computer slept, or its browser restarted. Open the page again.',
    },
  });
});

test('it refuses a part that the view does not have, and says how many it has', async () => {
  const ctx = await setupTest();
  const read = await ctx.assistant.act('computer.browser-read', { viewID: ctx.viewID, part: 2 });

  expect(read).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'missing', message: 'The view has 1 parts.' },
  });
});

test.each([
  ['neither a tab nor a view', {}],
  ['a part of a tab', { tabID: 't1', part: 1 }],
])('it refuses %s', async (_case, input) => {
  const ctx = await setupTest();
  const read = await ctx.assistant.act('computer.browser-read', input);

  expect(read.kind).toBe('invalid');
});
