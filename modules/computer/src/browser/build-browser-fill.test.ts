import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { buildControl } from '../test-utils/build-control.ts';
import { startComputerHost } from '../test-utils/start-computer-host.ts';

test('it fills a control with a long text', async () => {
  const ctx = await startComputerHost();

  ctx.desktop.web.set('https://tide.example/', {
    controls: [buildControl({ control: 'E1', role: 'textbox', name: 'Notes' })],
  });

  const opened = await ctx.assistant.act('computer.browser-open', { url: 'https://tide.example/' });

  invariant(opened.kind === 'done', 'the page opens');

  const value = 'high at six, low at noon. '.repeat(2000);

  const filled = await ctx.assistant.act('computer.browser-fill', {
    viewID: opened.value.viewID,
    control: 'E1',
    value,
  });

  expect(filled.kind).toBe('done');
  expect(ctx.desktop.asked.at(-1)).toMatchObject({ kind: 'fill', value });
});
