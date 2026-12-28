import { seedStaleProjections } from '@heynixie/events/test-utils';
import { files } from '@heynixie/files';
import { createOutsideStorage } from '@heynixie/files/test-utils';
import { PlaceRefusedError, checkNetworkPass } from '@heynixie/kernel';
import type { Policy } from '@heynixie/kernel';
import {
  buildSubjectsService,
  manualClock,
  startTestHost,
  waitForQuiet,
} from '@heynixie/kernel/test-utils';
import { sandboxes } from '@heynixie/sandboxes';
import { createFakeRuntime } from '@heynixie/sandboxes/test-utils';
import { secrets, withSecrets } from '@heynixie/secrets';
import invariant from 'tiny-invariant';
import { createWebPages } from '../create-web-pages.ts';
import type { LinkedSource, SearchReply, WebOptions } from '../types.ts';
import { buildMarkedPage } from './build-marked-page.ts';

interface SentRequest {
  readonly url: string;
  readonly headers: Headers;
  readonly signal: AbortSignal | null;
}

type SiteAnswer = (request: SentRequest) => Response | Promise<Response>;

interface WebHostState {
  // the transcript of the thread, or null for work of no thread
  transcriptID: string | null;

  // what the user typed
  readonly typed: Set<string>;

  // what the rules say of a host
  readonly denied: Map<string, 'deny' | 'ask'>;

  // the hosts and origins that no connection opens to
  readonly closed: Set<string>;

  // what the provider answers, in order, and then no hits
  readonly replies: (SearchReply | 'no-answer' | 'closed')[];
}

const SEARCH_ADDRESS = 'https://index.test/search';

// A host with the web feature, sites that the test writes, and a search provider that answers as the
// test says. The assistant works for the thread home.
export async function startWebHost(changed: Partial<WebOptions> = {}) {
  const runtime = createFakeRuntime();
  const outside = createOutsideStorage();
  const secretsService = secrets.create({ alsoKnown: new Set() });

  const sites = new Map<string, SiteAnswer>();

  const requests: string[] = [];
  const opened: string[] = [];
  const charges: string[] = [];

  runtime.at = (moment, id) => {
    if (moment === 'created') {
      opened.push(id);
    }

    return Promise.resolve();
  };

  const state: WebHostState = {
    transcriptID: 'first',
    typed: new Set(),
    denied: new Map(),
    closed: new Set(),
    replies: [],
  };

  const judge: Policy = (_wired, input) => {
    const destinations = 'destinations' in input.impact ? input.impact.destinations : [];
    const [found] = destinations.flatMap((place) => state.denied.get(place.id) ?? []);
    const text = found === undefined ? 'nothing speaks against it' : 'a rule of the test';

    return Promise.resolve({
      kind: found ?? 'allow',
      reason: { text, credits: [] },
    });
  };

  // The feature's own clock, which moves with the host's.
  const clock = manualClock(0);

  const web = createWebPages({
    clock,
    reader: {
      image: 'reader:1',
      limits: { vcpus: 1, memoryMiB: 64, diskMiB: 64 },
      readText: (_guest, page, maxTextBytes) =>
        Promise.resolve(buildMarkedPage(page.bytes, maxTextBytes)),
    },
    search: {
      name: 'Index',
      address: SEARCH_ADDRESS,
      dollars: 0.012,
      readHits: async (_input, reach) => {
        const reply = state.replies.shift() ?? { kind: 'hits', hits: [] };

        await reach.network.fetch(SEARCH_ADDRESS, { method: 'POST', secret: reach.key });

        if (reply === 'no-answer') {
          throw new Error('the provider hung up');
        }

        if (reply === 'closed') {
          throw new PlaceRefusedError('https://index.test', 'its name did not resolve');
        }

        return reply;
      },
    },
    paid: {
      charge: (_wired, charge) => {
        charges.push(`charge ${String(charge.dollars)}`);

        return Promise.resolve();
      },
      settle: (_wired, _key, mayBeBilled) => {
        const end = mayBeBilled ? 'keep' : 'give back';

        charges.push(end);

        return Promise.resolve();
      },
    },
    wasTyped: (_wired, _action, text) => Promise.resolve(state.typed.has(text)),
    readTranscript: () => {
      const id = state.transcriptID;
      const transcript = id === null ? null : { id };

      return Promise.resolve(transcript);
    },
    scanText: (text, scan) => {
      if (text.includes('hush')) {
        return { rule: 'a kept secret' };
      }

      return scan.shapes && /:\/\/[^/@:]*:[^/@]+@/u.test(text) ? { rule: 'a password' } : null;
    },
    scrubText: (text) => text.replaceAll('hush', '[cut]'),
    ...changed,
  });

  const testHost = await startTestHost({
    features: [web.feature],
    services: [
      files.create({
        storage: outside.storage,
        userID: 'user',
        threadType: 'desk.thread',
        opensUploads: () => true,
        scrubBytes: (bytes) => bytes,
        uploads: [{ types: ['image/png'], maxBytes: 1024 }],
      }),
      sandboxes.create({ runtime: runtime.runtime, onFailure: () => {} }),
      secretsService,
      buildSubjectsService('desk', ['thread']),
    ],
    workers: 'running',
    policy: judge,
    network: withSecrets(
      {
        localOrigins: new Set<string>(),
        connect: () => Promise.reject(new Error('the test opens no socket')),
        fetch: async (pass, url, init) => {
          const checked = checkNetworkPass(pass, url);

          const host = new URL(url).host;

          if (state.closed.has(host) || state.closed.has(new URL(url).origin)) {
            checked.takeBack();

            throw new PlaceRefusedError(new URL(url).origin, 'no connection opened', {
              canClear: true,
            });
          }

          requests.push(url);
          checked.noteHeard();

          const answer = sites.get(url) ?? (() => new Response('no such page', { status: 404 }));

          const reply = await answer({
            url,
            headers: new Headers(init?.headers),
            signal: init?.signal ?? null,
          });

          return reply;
        },
      },
      secretsService.unsealing,
    ),
  });

  const readTables = (from: Pick<typeof testHost, 'read'>) =>
    from.read(web.feature, async (tx) => ({
      pages: await tx.db.selectFrom('web_pages').selectAll().orderBy('seq').execute(),
      links: await tx.db.selectFrom('web_links').selectAll().orderBy('number').execute(),
      lastLink: await tx.db.selectFrom('web_last_link').select('number').executeTakeFirst(),
    }));

  const asker = () =>
    testHost.capability(undefined, { cause: [{ type: 'desk.thread', id: 'home' }] });

  return {
    ...testHost,
    web,
    state,

    // The URL of each request, in order.
    requests,

    // The ID of each sandbox that opened for a page.
    opened,
    charges,

    // Answers the URL with a page. In it, [words](https://a.test/) is a link.
    writePage: (url: string, text: string, init: ResponseInit = {}) => {
      sites.set(
        url,
        () => new Response(text, { headers: { 'content-type': 'text/html' }, ...init }),
      );
    },
    writeSite: (url: string, answer: SiteAnswer) => {
      sites.set(url, answer);
    },
    writeRedirect: (url: string, target: string) => {
      sites.set(url, () => new Response(null, { status: 302, headers: { location: target } }));
    },
    listHeldSandboxes: async () => {
      await waitForQuiet();

      return [...runtime.held.keys()];
    },

    // The page that was fetched last and still has its words, or null.
    readNewestPageID: async () => {
      const page = await testHost.read(web.feature, (tx) =>
        tx.db
          .selectFrom('web_pages')
          .select('page_id')
          .where('is_dropped', '=', 0)
          .orderBy('seq', 'desc')
          .executeTakeFirst(),
      );

      return page?.page_id ?? null;
    },
    fetch: (input: object) => asker().actByName('web.fetch', input),
    askIndex: (input: object) => asker().actByName('web.search', input),
    connect: (key = 'pear-pear-pear-pear') =>
      testHost.capability().actByName('web.connect', { key }),
    act: (operation: string, input: object = {}) =>
      testHost.capability().actByName(operation, input),

    // The operations that a list of the thread's tools shows now.
    listOffered: async () => {
      const offered = await testHost.host.readPorts((wired) => asker().listOffered(wired));

      return offered.map((entry) => entry.operation);
    },

    readFetchID: async () => {
      const activity = await testHost.capability().act('kernel.activity', {});

      invariant(activity.kind === 'done', 'nixie lists its activity');

      const fetch = activity.value.records.find((record) => record.operation === 'web.fetch');

      invariant(fetch, 'the fetch started');

      return fetch.id;
    },

    // What the record of each action of an operation says it did, oldest first.
    listSentences: async (operation: string) => {
      const activity = await testHost.capability().act('kernel.activity', {});

      invariant(activity.kind === 'done', 'nixie lists its activity');

      return activity.value.records
        .filter((record) => record.operation === operation)
        .map((record) => record.summary?.sentence ?? null);
    },

    // What you see when you open each action of an operation in the activity, oldest first.
    openResults: async (operation: string) => {
      const activity = await testHost.capability().act('kernel.activity', {});

      invariant(activity.kind === 'done', 'nixie lists its activity');

      const records = activity.value.records.filter((record) => record.operation === operation);

      return Promise.all(
        records.map(async (record) => {
          const read = await testHost.capability().act('kernel.result', { actionID: record.id });

          invariant(read.kind === 'done', 'nixie opens the result');

          return read.value;
        }),
      );
    },
    writeTags: (read: LinkedSource) =>
      testHost.write(web.feature, (tx) => web.tagLinks(tx.wired, { cause: [] }, read)),
    readPageText: (pageID: string) =>
      testHost.read(web.feature, (tx) => web.readPageText(tx.wired, { cause: [] }, pageID)),
    readTables: () => readTables(testHost),

    // The tables after a start that builds them again from the log alone.
    readRebuiltTables: async () => {
      await seedStaleProjections(testHost.store);

      const restarted = await testHost.restart();

      return readTables(restarted);
    },

    // Opens a new transcript, as a fresh start of the thread does.
    startAfresh: async (transcriptID: string) => {
      const ended = state.transcriptID;

      state.transcriptID = transcriptID;

      await testHost.write(web.feature, async (tx) => {
        if (ended !== null) {
          await web.endTranscript(tx.wired, ended);
        }
      });
    },

    // Moves the time in steps, and lets what fell due end after each.
    advance: async (durationMs: number, stepMs = durationMs) => {
      for (let left = durationMs; left > 0; left -= stepMs) {
        clock.advance(Math.min(stepMs, left));
        testHost.clock.advance(Math.min(stepMs, left));

        await waitForQuiet();
      }
    },
  };
}
