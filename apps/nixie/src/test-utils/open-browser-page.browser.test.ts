import { expect, onTestFinished, test } from 'bun:test';
import { openBrowserPage } from './open-browser-page.ts';

test('it clicks a button by its label as a person does and waits for the text it adds', async () => {
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: () =>
      new Response(
        "<button onclick=\"document.body.append(event.isTrusted ? 'Sown by hand' : 'Sown by script')\">Sow</button>",
        {
          headers: { 'content-type': 'text/html' },
        },
      ),
  });

  onTestFinished(async () => {
    await server.stop(true);
  });

  const page = await openBrowserPage(server.url.origin, () => Promise.resolve('unused-code'));

  await page.view.navigate(server.url.origin);
  await page.clickButton('Sow');

  const shown = await page.waitForText('Sown by');

  expect(shown).toInclude('SowSown by hand');
});
