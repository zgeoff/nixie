import { expect, onTestFinished } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, normalize, sep } from 'node:path';
import { waitFor } from '@zgeoff/testing';
import type { startAPIHost } from '../start-api-host.ts';

type APIHost = Awaited<ReturnType<typeof startAPIHost>>;

// Serves the web client and the host's API on one loopback origin, as nixie start does, and opens a
// Chrome tab on it that enrols with a code the signed-in test device issues. Both close when the
// test finishes. The host runs the code feature, which the standard distribution does not yet.
export async function openAPIHostPage(host: APIHost) {
  const webFolder = readWebClientBuild();

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    idleTimeout: 0,
    fetch: (request) => answerRequest(host, webFolder, request),
  });

  const view = new Bun.WebView({ backend: 'chrome', width: 1280, height: 860 });

  onTestFinished(async () => {
    view.close();

    await server.stop(true);
  });

  // A Secure cookie reaches a browser on plain HTTP only from localhost.
  const url = `http://localhost:${String(server.port)}`;

  // Chrome's protocol session starts with the first navigation.
  await view.navigate('about:blank');

  const waitForText = (text: string): Promise<string> =>
    waitFor(
      async () => {
        const shown: unknown = await view.evaluate('document.body.innerText');

        expect(String(shown)).toInclude(text);

        return String(shown);
      },
      { timeoutMs: 15_000, intervalMs: 100, label: text },
    );

  const waitForSelector = (selector: string): Promise<void> =>
    waitFor(
      async () => {
        const isShown: unknown = await view.evaluate(
          `document.querySelector(${JSON.stringify(selector)}) !== null`,
        );

        expect(isShown).toBe(true);
      },
      { timeoutMs: 15_000, intervalMs: 100, label: selector },
    );

  return {
    view,
    waitForText,
    waitForSelector,

    // Opens the conversation in a freshly enrolled browser.
    signIn: async () => {
      const issued = await host.client.sessions.issueCode({ clientActionID: crypto.randomUUID() });

      await view.navigate(`${url}/`);

      await waitForSelector('input[autocomplete=one-time-code]');

      await view.click('input[autocomplete=one-time-code]');
      await view.type(issued.code);
      await view.press('Enter');

      await waitForSelector('textarea');
    },
    clickButton: async (label: string) => {
      const script = `(() => {
        const button = [...document.querySelectorAll('button')].find((b) => b.textContent === ${JSON.stringify(label)} || b.getAttribute('aria-label') === ${JSON.stringify(label)});
        button?.click();
        return button !== undefined;
      })()`;

      await waitFor(
        async () => {
          const isClicked: unknown = await view.evaluate(script);

          expect(isClicked).toBe(true);
        },
        { timeoutMs: 15_000, intervalMs: 100, label },
      );
    },
  };
}

const builds = new Map<string, string>();

// The testbed serves the client's build and never imports the client's code, so it builds it from
// its folder by path.
const clientFolder = join(import.meta.dir, '..', '..', '..', '..', 'packages', 'web');

// Builds the web client once per test file into a temp folder, removed when the process exits.
function readWebClientBuild(): string {
  const cached = builds.get('client');

  if (cached !== undefined) {
    return cached;
  }

  const outFolder = mkdtempSync(join(tmpdir(), 'api-testbed-web-'));

  process.once('exit', () => {
    rmSync(outFolder, { recursive: true, force: true });
  });

  const build = Bun.spawnSync(
    ['bun', 'x', 'vite', 'build', '--outDir', outFolder, '--emptyOutDir', '--logLevel', 'error'],
    { cwd: clientFolder },
  );

  if (build.exitCode !== 0) {
    throw new Error(`the web client build failed: ${build.stderr.toString()}`);
  }

  builds.set('client', outFolder);

  return outFolder;
}

async function answerRequest(host: APIHost, webFolder: string, request: Request) {
  const pathname = new URL(request.url).pathname;

  if (pathname === '/rpc' || pathname.startsWith('/rpc/')) {
    return host.sendRequest(request);
  }

  const path = normalize(join(webFolder, pathname));
  const asset = Bun.file(path);
  const isInside = path.startsWith(join(webFolder, sep)) && pathname !== '/';
  const exists = isInside ? await asset.exists() : false;

  if (exists) {
    return new Response(asset);
  }

  return new Response(Bun.file(join(webFolder, 'index.html')));
}
