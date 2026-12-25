import { expect, test } from 'bun:test';
import { denyHost } from '../test-utils/deny-host.ts';
import type { ComputerHostOptions } from '../test-utils/start-computer-host.ts';
import { startComputerHost } from '../test-utils/start-computer-host.ts';

async function setupTest(options: ComputerHostOptions = {}) {
  const host = await startComputerHost(options);

  host.desktop.web.set('https://tide.example/', { title: 'Tides' });
  host.desktop.web.set('https://reef.example/', { title: 'Reef' });

  await host.assistant.act('computer.browser-open', { url: 'https://tide.example/' });

  return { ...host, listAsked: () => host.desktop.asked.map((ask) => ask.kind) };
}

test('it opens the page in the same tab', async () => {
  const ctx = await setupTest();

  const moved = await ctx.assistant.act('computer.browser-navigate', {
    tabID: 't1',
    url: 'https://reef.example',
  });

  expect(moved).toMatchObject({
    kind: 'done',
    value: { tabID: 't1', address: 'https://reef.example/', title: 'Reef' },
  });

  expect([...ctx.desktop.tabs.keys()]).toStrictEqual(['t1']);
});

test('it goes by the rules for the site it leads to', async () => {
  const ctx = await setupTest({ policy: denyHost('reef.example') });

  const moved = await ctx.assistant.act('computer.browser-navigate', {
    tabID: 't1',
    url: 'https://reef.example/',
  });

  expect(moved.kind).toBe('denied');
  expect(ctx.listAsked()).toStrictEqual(['open']);
});

test.each(['file:///etc/passwd', 'https://marlow:tide@reef.example/', 'reef.example'])(
  'it refuses %s, which is no web address it may open',
  async (url) => {
    const ctx = await setupTest();
    const moved = await ctx.assistant.act('computer.browser-navigate', { tabID: 't1', url });

    expect(moved.kind).toBe('invalid');
    expect(ctx.listAsked()).toStrictEqual(['open']);
  },
);

test('it refuses an address that holds a secret', async () => {
  const ctx = await setupTest({
    computer: { scanText: (text) => (text.includes('marlow-secret') ? { rule: 'kept' } : null) },
  });

  const moved = await ctx.assistant.act('computer.browser-navigate', {
    tabID: 't1',
    url: 'https://reef.example/?key=marlow-secret',
  });

  expect(moved).toMatchObject({ kind: 'refused', refusal: { kind: 'holds-secret' } });
  expect(ctx.listAsked()).toStrictEqual(['open']);
});

test('it refuses a tab that is not open, although a rule denies the site', async () => {
  const ctx = await setupTest({ policy: denyHost('reef.example') });

  const moved = await ctx.assistant.act('computer.browser-navigate', {
    tabID: 't9',
    url: 'https://reef.example/',
  });

  expect(moved).toMatchObject({ kind: 'refused', refusal: { kind: 'tab-closed' } });
});

test('it says that the site did not answer', async () => {
  const ctx = await setupTest();

  const moved = await ctx.assistant.act('computer.browser-navigate', {
    tabID: 't1',
    url: 'https://gone.example/',
  });

  expect(moved).toMatchObject({ kind: 'refused', refusal: { kind: 'unreachable' } });
});
