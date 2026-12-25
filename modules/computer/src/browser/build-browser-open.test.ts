import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { denyHost } from '../test-utils/deny-host.ts';
import { startComputerHost } from '../test-utils/start-computer-host.ts';

test('it says that the bot protection of a site answered in place of the page', async () => {
  const ctx = await startComputerHost();

  ctx.desktop.web.set('https://tide.example/', { status: 403, blocked: 'the site refused it' });

  const opened = await ctx.assistant.act('computer.browser-open', {
    url: 'https://tide.example/',
  });

  expect(opened).toMatchObject({
    kind: 'done',
    value: { status: 403, blocked: 'the site refused it' },
  });
});

test('it says nothing of a block or a challenge for an ordinary page', async () => {
  const ctx = await startComputerHost();

  ctx.desktop.web.set('https://tide.example/', { title: 'Tides', text: 'high at six' });

  const opened = await ctx.assistant.act('computer.browser-open', {
    url: 'https://tide.example/',
  });

  invariant(opened.kind === 'done', 'the page opens');

  expect(opened.value).toStrictEqual({
    viewID: expect.any(String),
    tabID: 't1',
    address: 'https://tide.example/',
    title: 'Tides',
    text: 'high at six',
    part: 1,
    parts: 1,
    status: 200,
    isNewDisk: true,
  });
});

test('it closes the new tab again when the page that opened is on a denied site', async () => {
  const ctx = await startComputerHost({ policy: denyHost('reef.example') });

  // The first address leads on to the denied site.
  ctx.desktop.web.set('https://tide.example/', { address: 'https://reef.example/' });

  const opened = await ctx.assistant.act('computer.browser-open', { url: 'https://tide.example/' });

  expect(opened).toMatchObject({ kind: 'refused', refusal: { kind: 'site-denied' } });
  expect(ctx.desktop.tabs.size).toBe(0);
});

test('it refuses a sixth tab, and says to close one', async () => {
  const ctx = await startComputerHost();

  ctx.desktop.web.set('https://tide.example/', {});

  const open = () => ctx.assistant.act('computer.browser-open', { url: 'https://tide.example/' });

  await open();
  await open();
  await open();
  await open();
  await open();

  const sixth = await open();

  expect(sixth).toMatchObject({ kind: 'refused', refusal: { kind: 'too-many-tabs' } });
});
