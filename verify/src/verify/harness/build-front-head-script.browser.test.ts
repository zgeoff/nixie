import { expect, onTestFinished, test } from 'bun:test';
import { buildFrontHeadScript } from './build-front-head-script';

async function setupTest() {
  const view = new Bun.WebView({ backend: 'chrome' });

  onTestFinished(() => {
    view.close();
  });

  await view.navigate('about:blank');

  return { view };
}

test('it builds a head script that installs the silent microphone after the audio drop, with calls on', async () => {
  const ctx = await setupTest();

  await ctx.view.evaluate(
    `document.head.append(Object.assign(document.createElement('script'), { textContent: ${JSON.stringify(buildFrontHeadScript(true))} }))`,
  );

  const microphoneRequests: unknown = await ctx.view.evaluate(
    'JSON.stringify(window.microphoneRequests)',
  );

  expect(microphoneRequests).toBe('[]');
});
