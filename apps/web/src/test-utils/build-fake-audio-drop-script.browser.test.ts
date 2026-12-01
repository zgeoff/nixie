import { expect, onTestFinished, test } from 'bun:test';
import { buildFakeAudioDropScript } from './build-fake-audio-drop-script';
import { waitForPage } from './wait-for-page';

// a page whose form takes a drop as the composer does, and keeps the name and size of each file
async function setupTest() {
  const view = new Bun.WebView({ backend: 'chrome' });

  onTestFinished(() => {
    view.close();
  });

  await view.navigate('about:blank');

  await view.evaluate(`(() => {
    document.body.innerHTML = '<form><textarea></textarea></form>';
    window.dropped = [];
    document.querySelector('form').addEventListener('drop', (event) => {
      window.dropped.push(...[...event.dataTransfer.files].map((file) => [file.name, file.type, file.size]));
    });
  })()`);

  await view.evaluate(buildFakeAudioDropScript({ fileName: 'harbour.mp3', seconds: 60 }));

  return { view };
}

test('it drops an MP3 of the given length onto the message form on Control+Shift+Y', async () => {
  const ctx = await setupTest();

  await ctx.view.evaluate(
    "window.dispatchEvent(new KeyboardEvent('keydown', { ctrlKey: true, shiftKey: true, code: 'KeyY' }))",
  );

  await waitForPage(ctx.view, 'window.dropped.length === 1', 8000);

  const dropped: unknown = await ctx.view.evaluate('JSON.stringify(window.dropped)');

  // 2,297 frames of 417 bytes make 60 seconds at 44.1 kHz
  expect(JSON.parse(String(dropped))).toStrictEqual([['harbour.mp3', 'audio/mpeg', 957_849]]);
});

test('it drops nothing on any other key', async () => {
  const ctx = await setupTest();

  await ctx.view.evaluate(
    "window.dispatchEvent(new KeyboardEvent('keydown', { ctrlKey: true, code: 'KeyY' }))",
  );

  const dropped: unknown = await ctx.view.evaluate('JSON.stringify(window.dropped)');

  expect(JSON.parse(String(dropped))).toStrictEqual([]);
});
