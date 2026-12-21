import { expect, onTestFinished, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { createFrameLog } from './create-frame-log.ts';

test('it collects what Chrome logs for a sandboxed frame that blocks a script', async () => {
  const ctx = await setupTest();

  ctx.setPage('<iframe sandbox="" srcdoc="<script>1</script>"></iframe>');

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

test('it clicks a link inside a sandboxed frame', async () => {
  const ctx = await setupTest();

  ctx.setPage(
    `<iframe sandbox="" style="position:absolute;left:0;top:0;width:600px;height:400px;border:0" srcdoc="<a href='/away' target='_top' style='position:fixed;inset:0;display:block'>Open</a>"></iframe>`,
  );

  const log = await createFrameLog(ctx.view);

  await ctx.view.navigate(`${ctx.origin}/`);
  await log.writeClick(200, 150);

  await waitFor(
    () => {
      expect(log.texts).toContainEqual(
        expect.stringContaining('Unsafe attempt to initiate navigation for frame with origin'),
      );
    },
    { label: 'the log holds the blocked navigation the click starts' },
  );
});

async function setupTest() {
  const state = { page: '' };

  const answerRequest = (): Response =>
    new Response(state.page, { headers: { 'content-type': 'text/html' } });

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

  return {
    origin: server.url.origin,
    view,
    setPage: (page: string) => {
      state.page = page;
    },
  };
}
