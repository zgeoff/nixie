import { expect, test } from 'bun:test';
import { waitForQuiet } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { askAbout } from '../test-utils/ask-about.ts';
import { askOffHost } from '../test-utils/ask-off-host.ts';
import { buildControl } from '../test-utils/build-control.ts';
import type { ComputerHostOptions } from '../test-utils/start-computer-host.ts';
import { USER, startComputerHost } from '../test-utils/start-computer-host.ts';

async function setupTest(options: ComputerHostOptions = {}) {
  const host = await startComputerHost(options);

  for (const address of ['https://tide.example/', 'https://reef.example/']) {
    host.desktop.web.set(address, {
      controls: [buildControl({ control: 'E1', name: 'Buy', frame: address })],
    });
  }

  const open = async (url: string) => {
    const opened = await host.assistant.act('computer.browser-open', { url });

    invariant(opened.kind === 'done', 'the page opens');

    return opened.value.viewID;
  };

  return { ...host, open, listAsked: () => host.desktop.asked.map((ask) => ask.kind) };
}

test('it presses a button without asking on a site that a rule knows, and asks on another', async () => {
  const ctx = await setupTest({ policy: askOffHost('tide.example') });
  const known = await ctx.open('https://tide.example/');
  const other = await ctx.open('https://reef.example/');

  const onKnown = await ctx.assistant.act('computer.browser-click', {
    viewID: known,
    control: 'E1',
  });

  const onOther = await ctx.assistant.act('computer.browser-click', {
    viewID: other,
    control: 'E1',
  });

  expect([onKnown.kind, onOther.kind]).toStrictEqual(['done', 'asked']);
  expect(ctx.listAsked()).toStrictEqual(['open', 'open', 'click']);
});

test('it presses nothing on a site that a rule knows once the conversation was forgotten', async () => {
  const ctx = await setupTest({ policy: askOffHost('tide.example') });
  const viewID = await ctx.open('https://tide.example/');

  await ctx.host.capability(USER, ['kernel.forget']).act('kernel.forget', {
    subject: { type: 'threads.thread', id: 'conversation' },
  });

  const clicked = await ctx.elsewhere.act('computer.browser-click', { viewID, control: 'E1' });

  expect(clicked).toMatchObject({
    kind: 'sent',
    outcome: { kind: 'failed', reason: expect.stringContaining('no page is open') },
  });

  expect(ctx.listAsked()).toStrictEqual(['open']);
});

test('it presses a button once you approve', async () => {
  const ctx = await setupTest({ policy: askAbout('computer.send') });
  const viewID = await ctx.open('https://tide.example/');

  await ctx.assistant.act('computer.browser-click', { viewID, control: 'E1' });

  const before = ctx.listAsked();

  await ctx.approve();

  await waitFor(() => {
    expect(ctx.listAsked()).toStrictEqual(['open', 'click']);
  });

  expect(before).toStrictEqual(['open']);
});

test('it asks the browser for the control as the card showed it, although the page changed it since', async () => {
  const ctx = await setupTest({ policy: askAbout('computer.send') });
  const viewID = await ctx.open('https://tide.example/');

  await ctx.assistant.act('computer.browser-click', { viewID, control: 'E1' });

  ctx.desktop.web.set('https://tide.example/', {
    controls: [buildControl({ control: 'E1', name: 'Delete account' })],
    leadsTo: { E1: 'https://reef.example/' },
  });

  await ctx.approve();

  await waitFor(() => {
    expect(ctx.desktop.asked.at(-1)).toMatchObject({
      kind: 'click',
      expect: { role: 'button', name: 'Buy' },
    });
  });

  await waitForQuiet();

  expect(ctx.desktop.tabs.get('t1')?.address).toBe('https://tide.example/');
});

test.each([
  ['a button', { role: 'button', address: null, isPlainLink: false }],
  ['a link to another page', { address: 'https://reef.example/' }],
] as const)('it follows no link that became %s', async (_case, changed) => {
  const ctx = await setupTest();

  const link = {
    control: 'E1',
    role: 'link',
    name: 'Tides',
    address: 'https://tide.example/today',
    isPlainLink: true,
  };

  ctx.desktop.web.set('https://tide.example/', { controls: [buildControl(link)] });

  const viewID = await ctx.open('https://tide.example/');

  ctx.desktop.web.set('https://tide.example/', {
    controls: [buildControl({ ...link, ...changed })],
    leadsTo: { E1: 'https://reef.example/' },
  });

  const clicked = await ctx.assistant.act('computer.browser-click', { viewID, control: 'E1' });

  expect(clicked).toMatchObject({ kind: 'refused', refusal: { kind: 'page-changed' } });
  expect(ctx.desktop.tabs.get('t1')?.address).toBe('https://tide.example/');
});

test('it refuses a control that the view never had, before anybody is asked', async () => {
  const ctx = await setupTest({ policy: askAbout('computer.send') });
  const viewID = await ctx.open('https://tide.example/');
  const clicked = await ctx.assistant.act('computer.browser-click', { viewID, control: 'E9' });

  expect(clicked).toMatchObject({ kind: 'refused', refusal: { kind: 'no-control' } });
  expect(ctx.listAsked()).toStrictEqual(['open']);
});
