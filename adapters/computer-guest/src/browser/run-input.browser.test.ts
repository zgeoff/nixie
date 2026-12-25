import { expect, test } from 'bun:test';
import { toSettledResult } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { startTestBrowser } from '../test-utils/start-test-browser.ts';
import { runInput } from './run-input.ts';

test('it ends a press that outlasts its limit only once the press has landed', async () => {
  const ctx = await startTestBrowser({
    pages: {
      '/stalls': `<button onmousedown="stall()" onclick="tell('/landed')">Go</button><script>
        const tell = (path) => { const call = new XMLHttpRequest(); call.open('POST', path, false); call.send(); };
        const stall = () => { const from = Date.now(); while (Date.now() - from < 2000); };
      </script>`,
      '/landed': '',
    },
  });

  await ctx.open('/stalls');

  const frame = ctx.state.tabs.get('t1')?.page.mainFrame();

  invariant(frame !== undefined, 'the page is open');

  const button = await frame.$('button');

  invariant(button !== null, 'the page has a button');

  const pressed = await toSettledResult(runInput(frame, () => button.click({ timeout: 1000 })));

  expect({ status: pressed.status, arrived: ctx.site.readLines() }).toStrictEqual({
    status: 'rejected',
    arrived: ['GET shop.example/stalls', 'POST shop.example/landed'],
  });
});
