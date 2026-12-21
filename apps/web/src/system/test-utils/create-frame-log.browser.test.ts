import { expect, onTestFinished, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { createFrameLog } from './create-frame-log.ts';

test('it collects what Chrome logs for a sandboxed frame that blocks a script', async () => {
  const ctx = await setupTest();
  const log = await createFrameLog(ctx.view);

  await ctx.view.navigate(`${ctx.origin}/`);

  await waitFor(
    () => {
      expect(log.texts).toContainEqual(
        expect.stringContaining("Blocked script execution in 'about:srcdoc'"),
      );
    },
    { label: 'the log holds the blocked script' },
  );
});

async function setupTest() {
  const page = '<iframe sandbox="" srcdoc="<script>1</script>"></iframe>';

  const answerRequest = (): Response =>
    new Response(page, { headers: { 'content-type': 'text/html' } });

  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: answerRequest });

  onTestFinished(async () => {
    await server.stop(true);
  });

  const view = new Bun.WebView({ backend: 'chrome' });

  onTestFinished(() => {
    view.close();
  });

  await view.navigate('about:blank');
  await view.cdp('Network.clearBrowserCookies');

  return { origin: server.url.origin, view };
}
