import { onTestFinished } from 'bun:test';
import type { Actor, SubjectRef } from '@heynixie/kernel';
import { buildSubjectsService, startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { secrets, withSecrets } from '@heynixie/secrets';
import type { SecretsService } from '@heynixie/secrets';
import { threads } from '@heynixie/threads';
import { buildBench } from '@heynixie/threads/test-utils';
import { timers } from '@heynixie/timers';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { makeAccountNews } from '../accounts/make-account-news.ts';
import { DAY_MS } from '../constants.ts';
import { createGoogle } from '../create-google.ts';
import type { GoogleOptions, Permission } from '../types.ts';
import { startStandInGoogle } from './start-stand-in-google.ts';
import type { StandInAccount } from './start-stand-in-google.ts';

export type GoogleHost = Awaited<ReturnType<typeof startGoogleHost>>;

interface ConnectOptions {
  // The account to sign in to again.
  readonly accountID?: string;
  readonly leftOut?: readonly Permission[];
  readonly lastsMs?: number;
}

const YOU: Actor = { id: 'you', label: 'You' };
const ASSISTANT: Actor = { id: 'assistant', label: 'The assistant' };

// A stretch of background work, and a browser that you signed in to nixie.
const RUN_TYPE = 'desk.run';
const SESSION_TYPE = 'desk.session';
const connectedSchema = z.object({ authorizeURL: z.string() });
const storedNews = z.object({ value: z.unknown() });

// A host with the Google feature on a stand-in Google, whose workers run on the manual clock. A thread
// named home hears the news.
export async function startGoogleHost(changed: Partial<GoogleOptions> = {}) {
  const google = startStandInGoogle();

  onTestFinished(() => google.stop());

  const options: GoogleOptions = {
    news: { threadID: 'home' },
    runType: RUN_TYPE,
    ownerName: 'Wren',
    returnURL: 'https://nixie.example.org/sign-in/return',
    keepSeenMs: 90 * DAY_MS,
    ...changed,
  };

  const createParts = () => {
    const service = secrets.create({
      alsoKnown: new Set(),
      browsers: {
        isSessionOpen: () => Promise.resolve(true),
        sessionType: SESSION_TYPE,
        returnURL: options.returnURL,
      },
    });

    const parts = { service, feature: createGoogle(options), bench: buildBench({}) };

    return {
      ...parts,
      features: [parts.feature.feature, parts.bench.feature] as const,
      services: [
        service,
        timers.create(),
        buildSubjectsService('desk', ['run', 'session']),
        threads.create({
          actorID: ASSISTANT.id,
          userID: YOU.id,
          operationsFor: () => [],
          isKindNamed: () => true,
          wakeLimit: { times: 9, tells: 'home' },
        }),
      ] as const,
    };
  };

  const judged: { readonly operation: string; readonly widensAccess: boolean }[] = [];
  const first = createParts();
  const latest: { service: SecretsService } = { service: first.service };

  const testHost = await startTestHost({
    features: first.features,
    services: first.services,
    actors: [YOU, ASSISTANT],
    scrubText: (text) => latest.service.scrubText(text),
    scrubPayload: (event) => latest.service.scrubPayload(event),
    network: withSecrets(google.network, {
      fetch: (...given) => latest.service.unsealing.fetch(...given),
      connect: (...given) => latest.service.unsealing.connect(...given),
    }),
    policy: (_wired, input) => {
      judged.push({ operation: input.operation, widensAccess: input.impact.widensAccess });

      return Promise.resolve({ kind: 'allow', reason: { text: 'the test policy', credits: [] } });
    },
    startMs: Date.parse('2027-03-01T09:00:00Z'),
    workers: 'running',
  });

  const now = { host: testHost, parts: first };

  // Returns once every worker sleeps and no request is out. A worker goes on in the turns after an
  // answer, so two quiet rounds with nothing sent between them say so.
  const settle = async (): Promise<void> => {
    let seen = -1;

    while (seen !== google.requests.length) {
      seen = google.requests.length;

      await waitForQuiet();

      await google.waitForAnswers();

      await waitForQuiet();
    }
  };

  const act = (operation: string, input: object = {}, cause: readonly SubjectRef[] = []) =>
    now.host.capability(undefined, { cause }).actByName(operation, input);

  // Does it as you do on the page, from a browser that you signed in to nixie.
  const actInBrowser = (operation: string, input: object = {}) =>
    act(operation, input, [{ type: SESSION_TYPE, id: 'laptop' }]);

  const finish = async (authorizeURL: string, account: StandInAccount, consent: object = {}) => {
    const back = await google.agree(authorizeURL, account, consent);

    const finished = await latest.service.finishSignIn({
      sessionID: 'laptop',
      state: back.get('state') ?? '',
      code: back.get('code'),
      error: back.get('error'),
      issuer: back.get('iss'),
    });

    await settle();

    return finished;
  };

  const readAccountID = async (address: string) => {
    const accounts = await listAccounts();

    const account = accounts.accounts.find((one) => one.address === address);

    invariant(account !== undefined, `${address} is connected`);

    return account.accountID;
  };

  const listAccounts = async () => {
    const listed = await now.host.capability().act('google.list-accounts', {});

    invariant(listed.kind === 'done', `the list ended ${listed.kind}`);

    return listed.value;
  };

  await testHost.host.writePorts((wired) =>
    first.bench.work.open(wired, { id: 'home', cause: [] }),
  );

  return {
    google,

    // What the rules were asked, in order.
    judged,
    clock: testHost.clock,
    act,
    actInBrowser,
    finish,
    settle,
    readAccountID,
    listAccounts,

    // The host as it runs now, for a test that reads the log or writes as the feature.
    getHost: () => now.host,
    getFeature: () => now.parts.feature,
    setClient: (clientID = 'plots-1.apps.googleusercontent.com') =>
      act('google.set-client', { clientID, clientSecret: 'client-secret-marrow' }),

    // Connects the account from start to end, or signs in to one again, and returns its ID.
    connect: async (account: StandInAccount, asked: ConnectOptions = {}) => {
      const { accountID, ...consent } = asked;
      const input = accountID === undefined ? {} : { accountID };

      const begun = await actInBrowser('google.connect', input);

      invariant(begun.kind === 'done', `the sign-in began ${JSON.stringify(begun)}`);

      const finished = await finish(
        connectedSchema.parse(begun.value).authorizeURL,
        account,
        consent,
      );

      invariant(finished.kind === 'finished', `the sign-in ended ${JSON.stringify(finished)}`);

      return readAccountID(account.address);
    },

    // The accounts that a new task is held to.
    readUsable: () => now.host.host.readPorts((wired) => now.parts.feature.readAccounts(wired)),
    readOwnPlaces: () => now.host.host.readPorts((wired) => now.parts.feature.readOwnPlaces(wired)),

    // Moves the clock in one step, so each time that falls due in it comes.
    advance: async (durationMs: number) => {
      testHost.clock.advance(durationMs);

      await settle();
    },

    // The words of the news, oldest first, with each time as an ISO date.
    readNews: async () => {
      const said = await now.host.readKindPayloads('threads.delivered');

      const accountNews = makeAccountNews(options.ownerName);
      const formatWords = accountNews.formatWords;

      invariant(formatWords !== undefined, 'the news has words');

      return said.flatMap((payload) => {
        if (payload.kind !== 'present') {
          return [];
        }

        const value = accountNews.value.parse(storedNews.parse(payload.payload).value);

        return [formatWords({ ...value, ...toShownTimes(value) })];
      });
    },
    crash: async () => {
      const next = createParts();

      latest.service = next.service;

      now.host = await now.host.crash(next.features, next.services);

      now.parts = next;

      await settle();
    },
  };
}

interface Times {
  readonly brokenSinceMs: number | null;
  readonly lastWorkedAtMs: number | null;
  readonly endsAtMs: number | null;
}

function toShownTimes(times: Times) {
  return {
    brokenSinceMs: toShown(times.brokenSinceMs),
    lastWorkedAtMs: toShown(times.lastWorkedAtMs),
    endsAtMs: toShown(times.endsAtMs),
  };
}

function toShown(atMs: number | null): string | null {
  return atMs === null ? null : new Date(atMs).toISOString();
}
