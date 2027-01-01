import { onTestFinished } from 'bun:test';
import { files } from '@heynixie/files';
import { createOutsideStorage } from '@heynixie/files/test-utils';
import type {
  ActionResult,
  Actor,
  Clock,
  Impact,
  Policy,
  SubjectRef,
  UseLimit,
} from '@heynixie/kernel';
import {
  buildSubjectsService,
  manualClock,
  startTestHost,
  waitForQuiet,
} from '@heynixie/kernel/test-utils';
import { sandboxes } from '@heynixie/sandboxes';
import { createFakeRuntime } from '@heynixie/sandboxes/test-utils';
import { secrets, withSecrets } from '@heynixie/secrets';
import type { SecretsService } from '@heynixie/secrets';
import { threads } from '@heynixie/threads';
import { buildBench, buildChores } from '@heynixie/threads/test-utils';
import { timers } from '@heynixie/timers';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { makeAccountNews } from '../accounts/make-account-news.ts';
import { DAY_MS } from '../constants.ts';
import { createGoogle } from '../create-google.ts';
import type { mailMatch } from '../gmail/arrivals/mail-match.ts';
import { mailArrived } from '../gmail/arrivals/mail-offers.ts';
import { readAccounts } from '../state/read-accounts.ts';
import { toAccountAddress } from '../state/to-account-address.ts';
import type { GoogleOptions, Permission } from '../types.ts';
import { buildGmailOptions } from './gmail/build-gmail-options.ts';
import type { GmailState } from './gmail/build-gmail-options.ts';
import { startStandInGoogle } from './start-stand-in-google.ts';
import type { StandInAccount } from './start-stand-in-google.ts';

export type GoogleHost = Awaited<ReturnType<typeof startGoogleHost>>;

type BenchStep = NonNullable<Parameters<typeof buildBench>[0]['runStep']>;

interface AskedInRun {
  readonly key: string;
  readonly operation: string;
  readonly input: object;
  readonly answer: PromiseWithResolvers<ActionResult>;
}

interface ConnectOptions {
  // The account to sign in to again.
  readonly accountID?: string;
  readonly leftOut?: readonly Permission[];
  readonly lastsMs?: number;
}

interface HostRules {
  // What the rules say of an action.
  rule: (input: Parameters<Policy>[1]) => 'allow' | 'ask' | 'deny';
}

interface JudgedImpact extends Pick<Impact, 'undoable'> {
  readonly effects: readonly string[];

  // The mail addresses that it reaches.
  readonly reaches: readonly string[];
}

const YOU: Actor = { id: 'you', label: 'You' };
const ASSISTANT: Actor = { id: 'assistant', label: 'The assistant' };

// A stretch of background work, and a browser that you signed in to nixie.
const RUN_TYPE = 'bench.job';
const SESSION_TYPE = 'desk.session';
const connectedSchema = z.object({ authorizeURL: z.string() });
const storedNews = z.object({ value: z.unknown() });

// A host with the Google feature on a stand-in Google, whose workers run on the manual clock. A thread
// named home hears the news.
export async function startGoogleHost(changed: Partial<GoogleOptions> = {}) {
  const google = startStandInGoogle();

  onTestFinished(google.stop);

  const gmail: GmailState = { readsHTML: true, isInConversation: true };
  const runtime = createFakeRuntime();
  const outside = createOutsideStorage();

  // The host makes its clock, and the feature that reads it is built first.
  const running: { clock: Clock } = { clock: manualClock(0) };

  const options: GoogleOptions = {
    ...buildGmailOptions(gmail),
    news: { threadID: 'home' },
    ownerName: 'Wren',
    clock: {
      now: () => running.clock.now(),
      sleep: (durationMs, signal) => running.clock.sleep(durationMs, signal),
    },
    readZone: () => Promise.resolve('Pacific/Auckland'),
    readShortID: (wired, subject) => now.host.host.shortIDs.readShortID(subject, wired),
    returnURL: 'https://nixie.example.org/sign-in/return',
    breakNoticeMs: 2 * DAY_MS,
    ...changed,
  };

  // What the next step of each thread acts with.
  const runActs = new Map<string, AskedInRun>();

  const runStep: BenchStep = async (step) => {
    const unread = await step.unread();

    const one = runActs.get(step.thread.id);

    if (one !== undefined) {
      const result = await step.act(one.key, one.operation, one.input);

      one.answer.resolve(result);
    }

    await step.commit((tx) => tx.take(unread));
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

    const filing = files.create({
      storage: outside.storage,
      threadType: 'threads.thread',
      scrubBytes: (bytes) => bytes,
      uploads: [{ types: ['text/csv'], maxBytes: 30 * 1024 * 1024 }],
    });

    const threading = threads.create({
      actorID: ASSISTANT.id,
      userID: YOU.id,
      operationsFor: () => [
        'google.list-accounts',
        'google.read-status',
        'google.mail-arrived',
        'google.calendar-create-event',
      ],
      isKindNamed: () => true,
      wakeLimit: { times: 9 },
    });

    const parts = {
      service,
      filing,
      threading,
      feature: createGoogle(options),
      bench: buildBench({ runStep }),
      chores: buildChores(),
    };

    return {
      ...parts,
      features: [parts.feature.feature, parts.bench.feature, parts.chores.feature] as const,
      services: [
        service,
        timers.create(),
        buildSubjectsService('desk', ['session']),
        filing,
        sandboxes.create({ runtime: runtime.runtime, onFailure: () => {} }),
        parts.threading,
      ] as const,
    };
  };

  const judged: { readonly operation: string; readonly widensAccess: boolean }[] = [];

  // The impact of each judged action, in order, and the operations that ask you first.
  const impacts: JudgedImpact[] = [];

  const asks = new Set<string>();

  const rules: HostRules = { rule: () => 'allow' };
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

      impacts.push({
        effects: input.effects,
        reaches: input.impact.destinations.flatMap((destination) =>
          destination.kind === 'address' ? [destination.id] : [],
        ),
        undoable: input.impact.undoable,
      });

      return Promise.resolve({
        kind: asks.has(input.operation) ? 'ask' : rules.rule(input),
        reason: { text: 'the test policy', credits: [] },
      });
    },
    startMs: Date.parse('2027-03-01T09:00:00Z'),
    workers: 'running',
  });

  running.clock = testHost.clock;
  google.gmail.settings.nowMs = () => testHost.clock.now();

  const now = { host: testHost, parts: first };

  // How many threads of their own wait for mail.
  let waiting = 0;

  // Returns once every worker sleeps and no request is out. A worker goes on in the turns after an
  // answer, so it has to be quiet once more after the last one.
  const settle = async (): Promise<void> => {
    let isOut = true;

    while (isOut) {
      await waitForQuiet();

      isOut = await google.waitForAnswers();
    }
  };

  const act = (operation: string, input: object = {}, cause: readonly SubjectRef[] = []) =>
    now.host.capability(undefined, { cause }).actByName(operation, input);

  // Acts while the clock runs a second at a time, for an answer that comes only later, and says how long
  // it took. It gives up after 10 minutes.
  const actOverTime = async (
    operation: string,
    input: object = {},
    cause: readonly SubjectRef[] = [],
  ) => {
    const startMs = testHost.clock.now();
    const ended: { atMs: number | null } = { atMs: null };

    const actAndNote = async () => {
      const result = await act(operation, input, cause);

      ended.atMs = testHost.clock.now();

      return result;
    };

    const acting = actAndNote();

    await settle();

    while (ended.atMs === null && testHost.clock.now() < startMs + 10 * 60_000) {
      testHost.clock.advance(1000);

      await settle();
    }

    const result = await acting;

    return { result, tookMs: (ended.atMs ?? 0) - startMs };
  };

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
    const accounts = await now.host.read(now.parts.feature.feature, readAccounts);

    const account = accounts.find((one) => one.address === toAccountAddress(address));

    invariant(account !== undefined, `${address} is connected`);

    return account.accountID;
  };

  const readCards = async () => {
    const questions = await now.host.capability().act('kernel.questions', { state: 'open' });

    invariant(questions.kind === 'done', 'the questions read');

    return questions.value;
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
    gmail,

    rules,

    // What the rules were asked, in order.
    judged,
    impacts,
    asks,
    clock: testHost.clock,
    act,
    actOverTime,
    actInBrowser,
    readOpenedFile: (fileID: string) => now.parts.filing.web.readOpened(fileID),

    // Acts for the thread home, which then hears of what it waits for.
    actInHome: (operation: string, input: object = {}) =>
      act(operation, input, [{ type: 'threads.thread', id: 'home' }]),
    finish,
    settle,
    readAccountID,
    listAccounts,

    // Acts as a stretch of background work that is held to the things given, in a thread of its own.
    actInRun: async (
      runID: string,
      operation: string,
      onlyUses: readonly UseLimit[],
      input: object = {},
    ) => {
      const answer = Promise.withResolvers<ActionResult>();
      const bench = now.parts.bench;

      runActs.set(runID, { key: operation, operation, input, answer });

      await now.host.write(bench.feature, async (tx) => {
        await bench.work.open(tx.wired, { id: runID, cause: [] });
      });

      // Holds the thread to those things as the run of an older store did.
      await now.host.write(now.parts.threading.owner, (tx) =>
        tx.append({
          kind: 'threads.run-began',
          subject: { type: 'threads.thread', id: runID },
          clear: {
            run: { type: RUN_TYPE, id: runID },
            operations: null,
            onlyUses: onlyUses.map((limit) => ({ type: limit.type, in: [...limit.in] })),
          },
        }),
      );

      await now.host.write(bench.feature, async (tx) => {
        await bench.messages.deliver(tx.wired, runID, 'text', {
          key: runID,
          value: { text: 'Go on.' },

          wake: true,
        });
      });

      return answer.promise;
    },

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

    // The accounts that an agent can be held to.
    readUsable: () => now.host.host.readPorts((wired) => now.parts.feature.readAccounts(wired)),
    readOwnPlaces: () => now.host.host.readPorts((wired) => now.parts.feature.readOwnPlaces(wired)),

    // Has a thread of its own wait for mail, and answers how that ended.
    waitForMail: async (match: z.input<typeof mailMatch>, windowMinutes = 1) => {
      const chores = now.parts.chores;
      const threadID = `chores/${String((waiting += 1))}`;

      await now.host.write(chores.feature, (tx) =>
        chores.work.open(tx.wired, { id: threadID, cause: [] }),
      );

      const set = await now.host.host
        .capability(ASSISTANT, ['threads.wait'], {
          cause: [{ type: 'threads.thread', id: threadID }],
        })
        .actByName('threads.wait', { when: { on: 'google.mail-arrived', match }, windowMinutes });

      return set;
    },

    // What the threads of the chores heard.
    readHeard: async () => {
      const chores = now.parts.chores;

      const heard = await now.host.read(chores.feature, (tx) => chores.readHeard(tx));

      return heard.flat();
    },

    // The subject of each mail that woke the thread home or a chore, oldest first.
    readWakes: async () => {
      const said = await now.host.readKindPayloads('threads.delivered');

      return said.flatMap((payload) => {
        const value =
          payload.kind === 'present' ? storedNews.parse(payload.payload).value : undefined;

        const mail = mailArrived.value.safeParse(value);

        return mail.success ? [mail.data.subject] : [];
      });
    },
    readCards,

    // Presses approve on the one card that is open, with what you changed on it.
    approve: async (edits: readonly object[] = []) => {
      const [card] = await readCards();

      invariant(card?.description.kind === 'drawn', 'a card is open');

      const answered = await act('kernel.answer', {
        questionID: card.id,
        seenDescriptionVersion: card.description.version,
        choice: 'approve',
        edits,
      });

      await settle();

      return answered;
    },
    countEvents: async (kind: string) => {
      const payloads = await now.host.readKindPayloads(kind);

      return payloads.length;
    },

    // How each action whose caller had stopped waiting ended.
    listNotices: () => now.host.notices.map((notice) => notice.result),

    // Moves the clock in one step, so each time that falls due in it comes.
    advance: async (durationMs: number) => {
      testHost.clock.advance(durationMs);

      await settle();
    },

    // The words of the news, oldest first, with each time as an ISO date.
    readNews: async () => {
      const said = await now.host.readKindPayloads('threads.delivered');

      const accountNews = makeAccountNews(options);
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
