import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startComputerHost } from '../test-utils/start-computer-host.ts';

async function setupTest() {
  const host = await startComputerHost();

  host.desktop.web.set('https://tide.example/', { title: 'Tides' });

  await host.assistant.act('computer.browser-open', { url: 'https://tide.example/' });

  return host;
}

test('it shows the picture after the scroll, and says that it reached the end', async () => {
  const ctx = await setupTest();
  const scrolled = await ctx.assistant.act('computer.browser-scroll', { tabID: 't1', to: 'down' });

  invariant(scrolled.kind === 'done', 'the tab scrolls');

  expect(scrolled.value).toStrictEqual({
    viewID: expect.any(String),
    tabID: 't1',
    isAtEnd: true,
    picture: expect.any(String),
  });
});

test.each(['up', 'E4'])('it asks the browser to scroll to %s', async (to) => {
  const ctx = await setupTest();

  await ctx.assistant.act('computer.browser-scroll', { tabID: 't1', to });

  expect(ctx.desktop.asked.at(-1)).toStrictEqual({
    kind: 'scroll',
    tab: 't1',
    to,
    withPicture: true,
  });
});

test('it says that the control to scroll to is no longer there', async () => {
  const ctx = await setupTest();

  ctx.desktop.reply = () => ({
    kind: 'stopped',
    reason: 'changed',
    mayHaveActed: false,
    front: null,
  });

  const scrolled = await ctx.assistant.act('computer.browser-scroll', { tabID: 't1', to: 'E4' });

  expect(scrolled).toMatchObject({ kind: 'refused', refusal: { kind: 'page-changed' } });
});
