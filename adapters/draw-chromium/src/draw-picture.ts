import { DRAW_ORIGIN, drawnPageErrors } from '@heynixie/screen-page';
import type { DrawRequest, DrawnPageError } from '@heynixie/screen-page';
import { chromium } from 'playwright-core';

export type DrawnPicture =
  | {
      readonly kind: 'drawn';
      readonly png: Uint8Array<ArrayBuffer>;
      readonly errors: readonly DrawnPageError[];
    }
  | { readonly kind: 'failed'; readonly reason: string };

export interface DrawOptions {
  // The bytes of a file that the request names.
  readonly readBytes: (path: string) => Promise<Uint8Array<ArrayBuffer>>;

  // The browser to start, or the one in the image when left out.
  readonly executablePath?: string;
  readonly readyMs?: number;
}

const REASON_CHARS = 2000;

// Opens the page at the size of the screen in a browser with an empty profile that reaches nothing,
// and takes a picture of exactly that size.
export async function drawPicture(
  request: DrawRequest,
  options: DrawOptions,
): Promise<DrawnPicture> {
  try {
    const browser = await chromium.launch({
      args: ['--disable-quic', '--hide-scrollbars', '--force-color-profile=srgb'],
      ...(options.executablePath === undefined ? {} : { executablePath: options.executablePath }),
    });

    try {
      const context = await browser.newContext({
        viewport: {
          width: Math.ceil(request.width / request.pixelRatio),
          height: Math.ceil(request.height / request.pixelRatio),
        },
        deviceScaleFactor: request.pixelRatio,
        serviceWorkers: 'block',
        timezoneId: request.zone,
      });

      return await drawIn(context, request, options);
    } finally {
      await browser.close();
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);

    return { kind: 'failed', reason: reason.slice(0, REASON_CHARS) };
  }
}

type BrowserContext = Awaited<
  ReturnType<Awaited<ReturnType<typeof chromium.launch>>['newContext']>
>;

const READY_MS = 10_000;

async function drawIn(
  context: BrowserContext,
  request: DrawRequest,
  options: DrawOptions,
): Promise<DrawnPicture> {
  const files = new Map(request.files.map((file) => [file.address, file]));

  await context.routeWebSocket('**/*', (socket) => socket.close({ code: 1008 }));

  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());

    const path = url.origin === DRAW_ORIGIN ? parsePath(url.pathname) : null;
    const file = path === null ? undefined : files.get(path);

    if (file === undefined) {
      await route.abort('blockedbyclient');

      return;
    }

    const bytes = await options.readBytes(file.file);

    await route.fulfill({
      status: 200,
      contentType: file.mediaType,
      headers: {
        'access-control-allow-origin': '*',
        'x-content-type-options': 'nosniff',
        ...(file.policy === null ? {} : { 'content-security-policy': file.policy }),
      },
      body: Buffer.from(bytes),
    });
  });

  const page = await context.newPage();

  const failures: string[] = [];

  page.on('pageerror', (error) => {
    failures.push(error.message);
  });

  await page.goto(`${DRAW_ORIGIN}/index.html`, { waitUntil: 'load' });

  try {
    await page.waitForFunction('globalThis.isDrawn === true', undefined, {
      timeout: options.readyMs ?? READY_MS,
    });
  } catch (error) {
    throw new Error(failures[0] ?? 'the page did not finish in time', { cause: error });
  }

  // A page may draw after it loaded, so the picture waits for two frames.
  await page.evaluate(
    'new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
  );

  const errors: unknown = await page.evaluate('globalThis.pageErrors');

  // The viewport takes whole pixels of its own, so a size that the ratio doesn't divide is cut to it.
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
    kind: 'drawn',
    png: Uint8Array.fromBase64(shot.data),
    errors: drawnPageErrors.parse(errors),
  };
}

function parsePath(pathname: string): string | null {
  try {
    return decodeURIComponent(pathname);
  } catch {
    return null;
  }
}
