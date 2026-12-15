import { expect, onTestFinished, test } from 'bun:test';
import { createDeviceSession } from '@heynixie/api/test-utils';
import { readDeviceByIdentity } from '@heynixie/devices';
import {
  makeDeviceToolCaller,
  seedWidget,
  startTestDevicesAPI,
} from '@heynixie/devices/test-utils';
import { startTestSite } from '@heynixie/egress/test-utils';
import { waitForCondition } from '@heynixie/testing';
import {
  setupSignedInBrowser,
  startBuiltWeb,
  startFrontProxy,
  waitForPage,
} from '@heynixie/web/test-utils';
import { renderEntryPath } from '@heynixie/wire/render';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { readDevicePreviewAssets } from './read-device-preview-assets';

async function setupTest(theme: 'light' | 'dark') {
  const api = await startTestDevicesAPI();
  const session = await createDeviceSession(api.context, 'kitchen display');
  const row = await readDeviceByIdentity(api.writer.db, session.sessionID);

  invariant(row);

  const device = row.deviceID;

  const web = await startBuiltWeb(api.url);

  const proxy = startFrontProxy({ apiURL: api.url, webURL: web.url });

  const view = new Bun.WebView({ backend: 'chrome' });

  onTestFinished(() => {
    view.close();
  });

  await view.navigate('about:blank');
  await view.cdp('Network.clearBrowserCookies');

  // Both pages see the same instant, even if Chrome crosses a minute between measurements.
  await view.cdp('Page.addScriptToEvaluateOnNewDocument', {
    source: `Date.now = () => ${String(api.clock.now())}`,
  });

  await setupSignedInBrowser(view, { appURL: proxy.url, token: session.token });

  await view.evaluate(`localStorage.setItem('nixie.theme', '${theme}')`);
  await view.navigate(`${proxy.url}/device`);

  await waitForCondition(() => api.streams.readPixels(device)?.theme === theme);

  const assets = await readDevicePreviewAssets();

  const call = makeDeviceToolCaller({
    ...api.context,
    readProjects: () => api.projects,
    streams: api.streams,
    readCallSession: () => Promise.resolve(null),
    preview: {
      assets,
      timeZone: 'UTC',

      // Open the files the tool sends to the guest in the same window that drew the live device.
      draw: async (request) => {
        const site = await startTestSite({
          scheme: 'http',
          names: ['localhost'],
          respond: (incoming) => {
            const path = new URL(incoming.url).pathname.slice(1);

            const file = request.files.find((candidate) => candidate.path === path);

            return file === undefined
              ? new Response(null, { status: 404 })
              : new Response(Buffer.from(file.base64, 'base64'), {
                  headers: { 'content-type': file.mediaType },
                });
          },
        });

        await view.navigate(`http://127.0.0.1:${String(site.port)}/${renderEntryPath}`);

        await waitForPage(view, 'window.__nixieReady === true');

        const shot = await view.screenshot({ format: 'png' });
        const png = await shot.bytes();

        return { kind: 'picture', png, refused: [] };
      },
    },
  });

  const region = z.object({
    name: z.string(),
    rect: z.array(z.number()),
    background: z.string(),
    frame: z.array(z.number()),
  });

  const measurements = z.object({ theme: z.string(), regions: z.array(region) });

  return {
    device,
    call,
    readScreen: async () => {
      await waitForPage(view, `document.querySelectorAll('[data-region] iframe').length === 3`);

      const result = await view.evaluate(`(() => {
        const bounds = element => {
          const rect = element.getBoundingClientRect();
          return [rect.x, rect.y, rect.width, rect.height];
        };
        const regions = Array.from(document.querySelectorAll('[data-region]'), element => ({
          name: element.dataset.region,
          rect: bounds(element),
          background: getComputedStyle(element).backgroundColor,
          frame: bounds(element.querySelector('iframe')),
        }));
        return { theme: document.documentElement.dataset.theme, regions };
      })()`);

      return measurements.parse(result);
    },
  };
}

test.each(['light', 'dark'] as const)(
  'it fits widget frames to the same regions on the live screen and in a %s preview',
  async (theme) => {
    const ctx = await setupTest(theme);

    const device = ctx.device;

    await ctx.call('device.layout', {
      device,
      columns: ['2fr', '1fr'],
      rows: ['2fr', '1fr'],
      regions: [
        { name: 'note', column: 1, row: 1, rowSpan: 2 },
        { name: 'clock', column: 2, row: 1 },
        { name: 'key', column: 2, row: 2, background: 'teal' },
      ],
    });

    const note = await seedWidget(ctx, { html: '<h1>Crossing</h1>' });
    const key = await seedWidget(ctx, { html: '<p>Map</p>' });
    const clock = await seedWidget(ctx, { html: '<time>08:00</time>' });

    await ctx.call('device.region', { device, region: 'note', instance: note });
    await ctx.call('device.region', { device, region: 'key', instance: key });
    await ctx.call('device.region', { device, region: 'clock', instance: clock });

    const live = await ctx.readScreen();

    await ctx.call('device.preview', { device });

    const preview = await ctx.readScreen();

    expect(live.theme).toBe(theme);
    expect(live.regions.map((item) => item.name)).toStrictEqual(['note', 'clock', 'key']);
    expect(preview).toStrictEqual(live);
  },
);
