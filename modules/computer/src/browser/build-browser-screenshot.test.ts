import { expect, test } from 'bun:test';
import { buildControl } from '../test-utils/build-control.ts';
import { startComputerHost } from '../test-utils/start-computer-host.ts';

async function setupTest() {
  const host = await startComputerHost();

  host.desktop.web.set('https://tide.example/', {
    title: 'Tides',
    text: 'high at six',
    controls: [buildControl()],
  });

  await host.assistant.act('computer.browser-open', { url: 'https://tide.example/' });

  return host;
}

test('it shows a picture of the tab with the words of its page', async () => {
  const ctx = await setupTest();
  const shot = await ctx.assistant.act('computer.browser-screenshot', { tabID: 't1' });

  expect(shot).toMatchObject({
    kind: 'done',
    value: { tabID: 't1', text: 'high at six', picture: expect.any(String) },
  });
});

test('it pictures one control as the newest view of the tab shows it', async () => {
  const ctx = await setupTest();

  const shot = await ctx.assistant.act('computer.browser-screenshot', {
    tabID: 't1',
    control: 'E1',
  });

  expect(shot).toMatchObject({ kind: 'done', value: { picture: expect.any(String) } });

  expect(ctx.desktop.asked.slice(-2)).toMatchObject([
    { kind: 'picture-control', tab: 't1', page: 1, control: 'E1', expect: { name: 'Go' } },
    { kind: 'read', tab: 't1' },
  ]);
});

test('it refuses a control that the newest view does not have', async () => {
  const ctx = await setupTest();

  const shot = await ctx.assistant.act('computer.browser-screenshot', {
    tabID: 't1',
    control: 'E9',
  });

  expect(shot.kind).toBe('invalid');
  expect(ctx.desktop.asked).toHaveLength(1);
});
