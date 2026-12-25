import { onTestFinished } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import { openNetwork } from '@heynixie/network';
import { createPageReader } from '@heynixie/page-reader';
import { readPageGuest } from '@heynixie/page-reader/test-utils';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { pickWebSettings } from '../../start/pick-web-settings.ts';
import type { NixieWebSettings } from '../../start/pick-web-settings.ts';
import { systemIDs } from '../../start/system-ids.ts';
import { startTestNixie } from '../../start/test-utils/start-test-nixie.ts';
import { buildJourneyClock } from '../../test-utils/build-journey-clock.ts';
import { buildScriptedModels } from '../../test-utils/build-scripted-models.ts';
import { buildStandInNetwork } from '../../test-utils/recover/build-stand-in-network.ts';
import { setupProcessSandboxes } from '../../test-utils/setup-process-sandboxes.ts';
import { writeInstalledStore } from '../../test-utils/write-installed-store.ts';

type SiteAnswer = () => Response | Promise<Response>;

// The names that lead to the test's own server, as a site of this machine may. Any other name finds an
// address that nixie never connects to.
const SITES = ['tides.test', 'quay.test'];

// The standard distribution on a model that answers from the script, with the real network, the real
// program that reads pages in a process sandbox, a server for the test's sites, and a stand-in for the
// search provider. It stops when the test ends.
export async function startWebJourney(
  replies: readonly ScriptedReply[] = [],
  web: NixieWebSettings = pickWebSettings({}),
) {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const folder = mkdtempSync(join(tmpdir(), 'nixie-web-'));

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const pages = new Map<string, SiteAnswer>();

  const requests: string[] = [];
  const found: { hits: readonly object[] } = { hits: [] };

  const answerRequest = (request: Request): Response | Promise<Response> => {
    const url = new URL(request.url);

    const address = `${request.headers.get('host')?.replace(/:\d+$/u, '') ?? ''}${url.pathname}`;

    requests.push(address);

    if (url.pathname.endsWith('/search')) {
      return request.headers.get('authorization') === 'Bearer pear-pear-pear-pear'
        ? Response.json({ data: { search: found.hits } })
        : Response.json({ error: [{ code: '2', message: 'Unauthorized' }] }, { status: 401 });
    }

    return pages.get(address)?.() ?? new Response('no such page', { status: 404 });
  };

  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: answerRequest });

  stack.defer(() => server.stop(true));

  const origins = SITES.map((site) => `http://${site}:${String(server.port)}`);

  // The addresses of each name that the test gives some.
  const names = new Map<string, readonly string[]>();

  const network = buildStandInNetwork(
    openNetwork({
      hostAddresses: [],
      deniedRanges: [],
      localOrigins: origins,
      resolveHost: (host) => Promise.resolve(names.get(host) ?? ['127.0.0.1']),
    }),
    { 'https://kagi.com': `http://127.0.0.1:${String(server.port)}` },
  );

  const store = await writeInstalledStore(folder);

  const runtime = setupProcessSandboxes();

  const guestScript = await readPageGuest();

  const scripted = buildScriptedProvider(replies);

  const started = await startTestNixie({
    config: { ...store, homeZone: 'UTC', web },
    network,
    deps: {
      clock: buildJourneyClock(Date.parse('2027-01-04T00:00:00Z')),
      ids: systemIDs,
      log: throwHookFailure,
      model: { ...buildScriptedModels(), harness: () => scripted.provider },
      pages: { runtime, reader: createPageReader({ image: 'guest:1', guestScript }) },
    },
  });

  invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);

  const nixie = started.nixie;

  stack.defer(async () => {
    await nixie.stop({ graceMs: 0 });
  });

  const act = async (operation: string, input: unknown) => {
    const became = await nixie.you.actByName(operation, input);

    invariant(became.kind === 'done', `${operation} ended ${JSON.stringify(became)}`);

    return became.value;
  };

  return {
    act,
    names,
    found,

    // Each request that reached the server, as its host and its path, in order.
    requests,

    // The URL of a page on the server, such as tides.test/spring.
    toURL: (address: string) => `http://${address.replace('/', `:${String(server.port)}/`)}`,
    writePage: (address: string, html: string) => {
      pages.set(
        address,
        () => new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } }),
      );
    },
    writeRedirect: (address: string, target: string) => {
      pages.set(address, () => new Response(null, { status: 302, headers: { location: target } }));
    },
    writeSite: (address: string, answer: SiteAnswer) => {
      pages.set(address, answer);
    },
    script: scripted.push,
    ask: (text: string) => act('conversation.post', { text }),

    // Waits until the model has read this many requests, and gives the last result in the last one.
    waitForResult: (count: number) =>
      waitFor(() => {
        const last = (scripted.requests[count - 1]?.messages ?? [])
          .flatMap((message) => (message.role === 'result' ? [message.text] : []))
          .at(-1);

        invariant(last !== undefined, 'the model has read no result yet');

        return last;
      }),

    // Waits until the model has read a result with these words, and gives it.
    waitForResultWith: (words: string) =>
      waitFor(() => {
        const result = scripted.requests
          .flatMap((request) => request.messages)
          .flatMap((message) => (message.role === 'result' ? [message.text] : []))
          .find((text) => text.includes(words));

        invariant(result !== undefined, `the model has read no result with ${words}`);

        return result;
      }),

    // Waits until the model has read this many requests, and gives the tools that the last one had.
    waitForTools: (count: number) =>
      waitFor(() => {
        const request = scripted.requests[count - 1];

        invariant(request !== undefined, 'the model has not been asked yet');

        return request.tools.map((tool) => tool.name);
      }),
  };
}
