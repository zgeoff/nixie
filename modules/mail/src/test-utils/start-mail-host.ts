import { files } from '@heynixie/files';
import { createOutsideStorage } from '@heynixie/files/test-utils';
import { createKernelPorts } from '@heynixie/kernel';
import type { Actor, Policy, SubjectRef } from '@heynixie/kernel';
import {
  createTestPassNetwork,
  forgetAndReadTraces,
  startTestHost,
  waitForQuiet,
} from '@heynixie/kernel/test-utils';
import { buildRawMail } from '@heynixie/mail-text/test-utils';
import type { RawMail } from '@heynixie/mail-text/test-utils';
import { sandboxes } from '@heynixie/sandboxes';
import { createFakeRuntime } from '@heynixie/sandboxes/test-utils';
import { secrets, withSecrets } from '@heynixie/secrets';
import { buildTestBrowsers } from '@heynixie/secrets/test-utils';
import { threads } from '@heynixie/threads';
import { buildChores, buildDesk } from '@heynixie/threads/test-utils';
import type { DeskModel } from '@heynixie/threads/test-utils';
import invariant from 'tiny-invariant';
import { createMail } from '../create-mail.ts';
import type { MailOptions } from '../types.ts';
import { buildMarkedPage } from './build-marked-page.ts';
import { createTestMailHost } from './create-test-mail-host.ts';

interface MailHostState {
  asksFirst: boolean;

  // Whether the sandboxed reader works.
  readsHTML: boolean;

  // Your own addresses, as the list of your places holds them.
  readonly yours: Set<string>;

  // What the assistant answers in the thread home.
  readonly answers: Awaited<ReturnType<DeskModel>>[];

  // What each turn of the thread home saw.
  readonly seen: (readonly string[])[];

  // The lines that nixie logged, in order.
  readonly logged: { readonly event: string; readonly [field: string]: unknown }[];
}

interface DeliveredMail extends RawMail {
  readonly hostID?: string;
  readonly receivedAtMs?: number;
}

interface CardEdit {
  readonly path: readonly string[];
  readonly value: string;
}

const START_MS = Date.parse('2026-12-20T09:00:00.000Z');
const YOU: Actor = { id: 'you', label: 'You' };
const ASSISTANT: Actor = { id: 'assistant', label: 'The assistant' };

const ASSISTANT_OPERATIONS = [
  'mail.send',
  'mail.reply',
  'mail.list',
  'mail.read',
  'mail.save-attachment',
  'threads.wait',
  'threads.stop-wait',
] as const;

// A host with the mail feature on a mail service in memory, whose workers run on the manual clock, chores
// that can wait for a mail, and a thread called home in which the assistant works. A send asks while
// asksFirst says so.
export async function startMailHost(changed: Partial<MailOptions> = {}) {
  const clock = { now: () => START_MS };
  const service = createTestMailHost();
  const network = createTestPassNetwork();
  const runtime = createFakeRuntime();
  const outside = createOutsideStorage();

  const state: MailHostState = {
    asksFirst: false,
    readsHTML: true,
    yours: new Set(),
    answers: [],
    seen: [],
    logged: [],
  };

  const policy: Policy = (_wired, input) =>
    Promise.resolve({
      kind: state.asksFirst && input.effects.includes('mail.send') ? 'ask' : 'allow',
      reason: { text: 'the test policy', credits: [], detail: { effects: [...input.effects] } },
    });

  let kernelPorts: ReturnType<typeof createKernelPorts>;

  const createParts = () => {
    kernelPorts = createKernelPorts();

    const secretsService = secrets.create({ browsers: buildTestBrowsers(), alsoKnown: new Set() });

    const mail = createMail({
      host: service.host,

      // The feature's own clock, which moves with the host's.
      clock: { now: () => clock.now(), sleep: (waitMs, signal) => sleepers.sleep(waitMs, signal) },
      isOwner: (actor) => actor.id === YOU.id,
      reader: {
        image: 'reader:1',
        limits: { vcpus: 1, memoryMiB: 64, diskMiB: 64 },
        readText: (_guest, page, maxTextBytes) =>
          state.readsHTML
            ? Promise.resolve(buildMarkedPage(page.bytes, maxTextBytes))
            : Promise.reject(new Error('the reader ended with no answer')),
      },
      tagLinks: null,
      scrubText: secretsService.scrubText,
      isYours: (_wired, place) => {
        const since = state.yours.has(place.id) ? { sinceSeq: 1 } : null;

        return Promise.resolve(since);
      },
      settings: {
        hostPollIntervalMs: 20_000,
        wakeWindowMs: 60 * 60_000,
        replyExpiryMs: 7 * 24 * 60 * 60_000,
      },
      ...changed,
    });

    const chores = buildChores();

    const desk = buildDesk({
      model: (transcript) => {
        state.seen.push(transcript);

        return Promise.resolve(state.answers.shift() ?? { text: 'Noted.' });
      },
    });

    const services = [
      secretsService,
      files.create({
        storage: outside.storage,
        threadType: 'threads.thread',
        scrubBytes: (bytes) => bytes,
        uploads: [{ types: ['text/csv'], maxBytes: 30 * 1024 * 1024 }],
      }),
      sandboxes.create({ runtime: runtime.runtime, onFailure: () => {} }),
      threads.create({
        capability: kernelPorts.capability,
        worker: ASSISTANT.id,
        isUserMessage: (id) => id === YOU.id,
        operationsFor: (kind) =>
          kind === 'chores' ? ['mail.arrived'] : ['mail.arrived', 'mail.send'],
        isKindNamed: () => true,
        wakeLimit: { times: 9 },
      }),
    ];

    return {
      mail,
      chores,
      desk,
      secretsService,
      features: [mail.feature, chores.feature, desk.feature] as const,
      services,
    };
  };

  const sleepers: { sleep: MailOptions['clock']['sleep'] } = {
    sleep: () => Promise.reject(new Error('the clock has not started')),
  };

  const parts = createParts();
  const current = { parts };

  const started = await startTestHost({
    get ports() {
      return kernelPorts;
    },
    features: parts.features,
    services: parts.services,
    actors: [YOU, ASSISTANT],
    policy,
    startMs: START_MS,
    workers: 'running',
    log: (event, fields) => {
      state.logged.push({ event, ...fields });
    },
    network: withSecrets(
      { ...network.network, localOrigins: new Set<string>() },
      {
        fetch: (...request) => current.parts.secretsService.unsealing.fetch(...request),
        connect: (...request) => current.parts.secretsService.unsealing.connect(...request),
      },
    ),
  });

  clock.now = () => started.clock.now();
  sleepers.sleep = (waitMs, signal) => started.clock.sleep(waitMs, signal);

  const running = { host: started };

  // How many threads of their own wait for mail.
  let waiting = 0;
  const delivered = { count: 0 };

  const act = (operation: string, input: unknown) =>
    running.host.capability().actByName(operation, input);

  // Acts as the assistant does in the thread home.
  const actInHome = (operation: string, input: unknown) => {
    const cause: readonly SubjectRef[] = [{ type: 'threads.thread', id: 'home' }];

    return running.host.host
      .capability(ASSISTANT, [...ASSISTANT_OPERATIONS], { cause })
      .actByName(operation, input);
  };

  await started.write(parts.desk.feature, (tx) =>
    parts.desk.work.open(tx.wired, { id: 'home', cause: [] }),
  );

  // Moves the clock a second at a time, so each worker and each wait that falls due on the way ends.
  const advance = async (durationMs: number, stepMs = 1000) => {
    for (let leftMs = durationMs; leftMs > 0; leftMs -= stepMs) {
      started.clock.advance(Math.min(stepMs, leftMs));

      await waitForQuiet();
    }
  };

  // The secrets service keeps the token, so every read scrubs it from then on.
  const connect = async (address = 'nixie@mail.example', token = 'pear-pear-pear') => {
    const connected = await act('mail.connect', { address, token });

    await waitForQuiet();

    return connected;
  };

  const listMail = async (input: object = {}) => {
    const listed = await running.host.capability().act('mail.list', input);

    invariant(listed.kind === 'done', `the list ended ${listed.kind}`);

    return listed.value;
  };

  const deliver = (mail: DeliveredMail = {}) => {
    delivered.count += 1;

    service.deliver({
      hostID: mail.hostID ?? `host-${String(delivered.count)}`,
      receivedAtMs: mail.receivedAtMs ?? Math.floor(started.clock.now() / 1000) * 1000,
      raw: buildRawMail(mail),
    });
  };

  return {
    service,
    network,
    outside,
    state,
    clock: started.clock,
    act,
    actInHome,
    advance,
    connect,
    listMail,
    deliver,
    you: started.capability(),

    // Delivers a mail, waits for the poll, and gives the ID of the newest mail.
    takeIn: async (mail: DeliveredMail = {}) => {
      deliver(mail);

      await advance(20_000);

      const listed = await listMail({ limit: 1 });

      const [newest] = listed.mails;

      invariant(newest !== undefined, 'the mail arrived');

      return newest;
    },
    listOffered: async () => {
      const listed = await running.host.host.readPorts((wired) =>
        running.host.capability().listOffered(wired),
      );

      return listed.map((one) => one.operation).filter((name) => name.startsWith('mail.'));
    },

    // Has a thread of its own wait for mail.
    waitForMail: async (match: object = {}, windowMinutes = 1) => {
      const chores = current.parts.chores;
      const threadID = `chores/${String((waiting += 1))}`;

      await running.host.write(chores.feature, (tx) =>
        chores.work.open(tx.wired, { id: threadID, cause: [] }),
      );

      const set = await running.host.host
        .capability(ASSISTANT, ['threads.wait'], {
          cause: [{ type: 'threads.thread', id: threadID }],
        })
        .actByName('threads.wait', { when: { on: 'mail.arrived', match }, windowMinutes });

      await waitForQuiet();

      return set;
    },

    // What the threads of the chores heard.
    readHeard: async () => {
      const heard = await running.host.read(current.parts.chores.feature, (tx) =>
        current.parts.chores.readHeard(tx),
      );

      return heard.flat();
    },
    readCards: async () => {
      const questions = await running.host.capability().act('kernel.questions', { state: 'open' });

      invariant(questions.kind === 'done', 'the questions read');

      return questions.value;
    },

    // Approves the one card that waits, with your edits, and gives what became of the answer.
    approveCard: async (edits: readonly CardEdit[] = []) => {
      const questions = await running.host.capability().act('kernel.questions', { state: 'open' });

      invariant(questions.kind === 'done', 'the questions read');

      const [card] = questions.value;

      invariant(card?.description.kind === 'drawn', 'a card waits');

      const answered = await running.host.capability().act('kernel.answer', {
        questionID: card.id,
        choice: 'approve',
        seenDescriptionVersion: card.description.version,
        ...(edits.length === 0 ? {} : { edits }),
      });

      invariant(answered.kind === 'done', () => `the answer ended ${answered.kind}`);

      return answered.value;
    },
    countEvents: async (kind: string) => {
      const payloads = await running.host.readKindPayloads(kind);

      return payloads.length;
    },

    // How each send whose caller had stopped waiting ended.
    listNotices: () => running.host.notices.map((notice) => notice.result),
    readFailing: async () => {
      const status = await running.host.capability().act('kernel.status', {});

      return status.kind === 'done' ? status.value.failing.map((one) => one.worker) : [];
    },
    readTraces: (words: string, forget: () => Promise<unknown>) =>
      forgetAndReadTraces(running.host, { words, forget }),
    readOwnAddress: (id: string) =>
      running.host.host.readPorts((wired) =>
        current.parts.mail.isOwnAddress(wired, { kind: 'address', id }),
      ),
    readGetsMail: (username: string | null) =>
      running.host.host.readPorts((wired) => current.parts.mail.readGetsMail(wired, username)),
    writeRestored: () =>
      running.host.writeRestored({ copyID: 'copy-1', takenAtMs: started.clock.now() }),
    crash: async () => {
      const next = createParts();

      running.host = await running.host.crash(next.features, next.services);

      current.parts = next;

      await waitForQuiet();
    },
  };
}
