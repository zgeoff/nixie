import { expect } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { registerTestCleanup, waitFor } from '@zgeoff/testing';

interface PageSize {
  readonly width: number;
  readonly height: number;
}

// Opens the page of parts in Chrome, as a phone that a finger touches, with the CSS that an app
// builds.
export async function openPartsPage(size: PageSize) {
  const folder = await mkdtemp(join(tmpdir(), 'parts-page-'));

  registerTestCleanup(() => rm(folder, { force: true, recursive: true }));

  const [script, styles] = await Promise.all([readScript(), readStyles(folder)]);

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    routes: {
      '/': new Response(
        '<!doctype html><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/parts.css"><body><script type="module" src="/parts.js"></script>',
        { headers: { 'content-type': 'text/html' } },
      ),
      '/parts.js': new Response(script, { headers: { 'content-type': 'text/javascript' } }),
      '/parts.css': new Response(styles, { headers: { 'content-type': 'text/css' } }),
    },
  });

  registerTestCleanup(() => server.stop(true));

  const view = new Bun.WebView({ backend: 'chrome', ...size });

  registerTestCleanup(() => {
    view.close();
  });

  // Chrome's protocol session starts with the first navigation.
  await view.navigate('about:blank');

  await view.cdp('Emulation.setDeviceMetricsOverride', {
    ...size,
    deviceScaleFactor: 1,
    mobile: true,
  });

  await view.cdp('Emulation.setTouchEmulationEnabled', { enabled: true });
  await view.navigate(server.url.href);

  await waitFor(async () => {
    const isDrawn: unknown = await view.evaluate("document.querySelector('main') !== null");

    expect(isDrawn).toBe(true);
  });

  return view;
}

async function readScript(): Promise<string> {
  const built = await Bun.build({
    define: { 'process.env.NODE_ENV': '"production"' },
    entrypoints: [join(import.meta.dirname, 'parts-page.tsx')],
    target: 'browser',
  });

  const [script] = built.outputs;

  return script === undefined ? '' : script.text();
}

const packageFolder = join(import.meta.dirname, '../..');

async function readStyles(folder: string): Promise<string> {
  const path = join(folder, 'parts.css');

  await Bun.$`node_modules/.bin/panda cssgen --silent --outfile ${path}`.cwd(packageFolder).quiet();

  return Bun.file(path).text();
}
