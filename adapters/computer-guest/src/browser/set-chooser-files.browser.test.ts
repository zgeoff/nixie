import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { buildFramePage } from '../test-utils/build-frame-page.ts';
import { startTestBrowser } from '../test-utils/start-test-browser.ts';
import { setChooserFiles } from './set-chooser-files.ts';

function setupTest() {
  return startTestBrowser({
    pages: {
      '/upload': buildFramePage((port) => `https://files.example:${port}/picker`),
      '/picker': '<input type="file" aria-label="Attachments">',
    },
  });
}

test('it gives no file to a chooser from an origin other than the one approved', async () => {
  const ctx = await setupTest();
  const opened = await ctx.open('/upload');

  const tab = ctx.state.tabs.get(opened.tab);

  invariant(tab !== undefined, 'the fixture tab opened');

  const input = tab.page.frameLocator('iframe').getByLabel('Attachments');

  const [chooser] = await Promise.all([tab.page.waitForEvent('filechooser'), input.click()]);

  await expect(
    setChooserFiles(chooser, ctx.shop, [
      { name: 'index.txt', mimeType: 'text/plain', buffer: Buffer.from('Two maps') },
    ]),
  ).rejects.toThrow('the file chooser opened on a different site');

  const files: unknown = await input.evaluate(
    "document.querySelector('input[type=file]').files.length",
  );

  expect(files).toBe(0);
});
