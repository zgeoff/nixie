import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RenderReply, RenderRequest } from '@heynixie/wire/render';
import { renderEntryPath, renderOrigin } from '@heynixie/wire/render';
import { chromium } from 'playwright-core';
import { readPageFile } from './read-page-file';

// the page sets this flag on `window` once its text has fitted its regions
const readyFlag = '__nixieReady';
const defaultReadyTimeoutMs = 10_000;

// Opens the request's files as a page at the screen's CSS size and pixel ratio, in a browser that
// starts on an empty profile and fetches nothing, and returns a picture of the page that is exactly
// the request's width and height in pixels.
export async function drawPicture(
  request: RenderRequest,
  readyTimeoutMs = defaultReadyTimeoutMs,
): Promise<RenderReply> {
  const profile = await mkdtemp(join(tmpdir(), 'nixie-render-'));

  const refused: string[] = [];

  try {
    const context = await chromium.launchPersistentContext(profile, {
      headless: true,
      viewport: {
        width: Math.ceil(request.width / request.pixelRatio),
        height: Math.ceil(request.height / request.pixelRatio),
      },
      deviceScaleFactor: request.pixelRatio,
      serviceWorkers: 'block',
      args: ['--disable-quic', '--hide-scrollbars', '--force-color-profile=srgb'],
    });

    try {
      await context.routeWebSocket('**/*', (socket) => socket.close({ code: 1008 }));

      await context.route('**/*', async (route) => {
        const file = readPageFile(request.files, route.request().url());

        if (file === null) {
          refused.push(route.request().url());

          await route.abort('blockedbyclient');

          return;
        }

        await route.fulfill({
          status: 200,
          contentType: file.mediaType,
          headers: { 'access-control-allow-origin': '*' },
          body: Buffer.from(file.base64, 'base64'),
        });
      });

      const page = await context.newPage();

      const errors: string[] = [];

      const report = (message: string): void => {
        if (errors.length < 20) {
          errors.push(message.slice(0, 2000));
        }
      };

      page.on('pageerror', (error) => {
        report(error.message);
      });

      page.on('console', (message) => {
        if (message.type() === 'error') {
          report(message.text());
        }
      });

      await page.goto(`${renderOrigin}${renderEntryPath}`, { waitUntil: 'load' });

      try {
        await page.waitForFunction(`window.${readyFlag} === true`, undefined, {
          timeout: readyTimeoutMs,
        });
      } catch (error) {
        throw errors.length === 0 ? error : new Error(errors.join('\n'), { cause: error });
      }

      // A page's script may draw on the frame after the load, so the picture waits for 2 frames
      await page.evaluate(
        'new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
      );

      // The viewport takes whole CSS pixels, so a width that the ratio does not divide leaves it a
      // pixel wider than the picture. A clip cuts the picture to the exact size. Its scale is
      // required, and the picture comes out at CSS size times the scale, so it takes the ratio.
      const session = await context.newCDPSession(page);

      const shot = await session.send('Page.captureScreenshot', {
        format: 'png',
        clip: {
          x: 0,
          y: 0,
          width: request.width / request.pixelRatio,
          height: request.height / request.pixelRatio,
          scale: request.pixelRatio,
        },
      });

      return {
        kind: 'picture',
        base64: shot.data,
        refused,
        ...(errors.length === 0 ? {} : { errors }),
      };
    } finally {
      await context.close();
    }
  } catch (error) {
    return { kind: 'failed', reason: error instanceof Error ? error.message : String(error) };
  } finally {
    await rm(profile, { recursive: true, force: true });
  }
}
