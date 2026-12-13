import { expect, onTestFinished, test } from 'bun:test';
import { createDeviceSession } from '@heynixie/api/test-utils';
import { readDeviceByIdentity } from '@heynixie/devices';
import { makeDeviceToolCaller, startTestDevicesAPI } from '@heynixie/devices/test-utils';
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

  const rect = z.array(z.number()).length(4);

  const measurements = z.object({
    layout: z.array(z.json()),
    lines: z.array(rect),
    label: z.string(),
    theme: z.string(),
    href: z.string().nullable(),
  });

  return {
    device,
    call,
    readScreen: async () => {
      await waitForPage(view, `document.querySelector('[data-live="clock"]') !== null`);

      const result = await view.evaluate(`(async () => {
        await document.fonts.ready;
        const bounds = rect => [rect.x, rect.y, rect.width, rect.height];
        const measure = element => {
          const style = getComputedStyle(element);
          return [bounds(element.getBoundingClientRect()), element.textContent,
            style.fontFamily, style.fontSize, style.fontWeight, style.lineHeight, style.color, style.backgroundColor];
        };
        const range = document.createRange();
        range.selectNodeContents(document.querySelector('[data-region="note"] p'));
        const link = document.querySelector('[data-region="key"] a');
        return {
          layout: ['[data-region="note"]', '[data-region="clock"]', '[data-region="key"]',
            'h1', 'strong', '[data-live="clock"]', '[data-region="key"] a'].map(selector => measure(document.querySelector(selector))),
          lines: Array.from(range.getClientRects(), bounds),
          label: link.textContent,
          theme: document.documentElement.dataset.theme,
          href: link.getAttribute('href'),
        };
      })()`);

      return measurements.parse(result);
    },
  };
}

test.each(['light', 'dark'] as const)(
  'it fits headings, bold text, wrapped lines, links and a clock as the live device does in %s mode',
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

    await ctx.call('device.region', {
      device,
      region: 'note',
      content: {
        kind: 'markdown',
        markdown:
          '# The crossing\n\nTake the **early ferry** across the channel and follow the lighthouse trail to the old stone pier.',
      },
    });

    const url = 'https://walks.example/map';

    await ctx.call('device.region', {
      device,
      region: 'key',
      content: { kind: 'markdown', markdown: `[Trail map](${url})` },
    });

    await ctx.call('device.region', {
      device,
      region: 'clock',
      content: { kind: 'live', live: 'clock', format: 'HH:mm' },
    });

    const live = await ctx.readScreen();

    await ctx.call('device.preview', { device });

    const preview = await ctx.readScreen();

    // Inline bold text can create several rectangles on one line.
    const lineTops = new Set(live.lines.map((line) => line[1]));

    expect(lineTops.size).toBeGreaterThan(1);
    expect(live.theme).toBe(theme);
    expect([live.label, live.href]).toStrictEqual(['Trail map', url]);
    expect(preview).toStrictEqual({ ...live, href: null });
  },
);
