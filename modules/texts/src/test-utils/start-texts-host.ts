import { createKernelPorts } from '@heynixie/kernel';
import type { Actor, Impact, Policy } from '@heynixie/kernel';
import { forgetAndReadTraces, startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { secrets } from '@heynixie/secrets';
import { buildTestBrowsers } from '@heynixie/secrets/test-utils';
import { threads } from '@heynixie/threads';
import { buildChores } from '@heynixie/threads/test-utils';
import { pick } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createTexts } from '../create-texts.ts';
import type { ArrivedText } from '../types.ts';
import { createTestProvider } from './create-test-provider.ts';

type DeliveredText = Pick<ArrivedText, 'providerID'> & Partial<ArrivedText>;

const START_MS = Date.parse('2026-12-20T09:00:00.000Z');
const YOU: Actor = { id: 'you', label: 'You' };
const ASSISTANT: Actor = { id: 'assistant', label: 'The assistant' };

// What asks while asksFirst says so.
const ASKING: ReadonlySet<string> = new Set([
  'texts.send',
  'texts.list',
  'texts.read',
  'texts.forget',
  'threads.wait',
]);

// A host with the texts feature on an in-memory provider, whose workers run on the manual clock, and
// chores that can wait for a text.
export async function startTextsHost() {
  const clock = { now: () => START_MS };
  const provider = createTestProvider(() => clock.now());
  const rules = { asksFirst: false };
  const judged: { operation: string; impact: Pick<Impact, 'uses' | 'price'> }[] = [];

  const policy: Policy = (_wired, input) => {
    judged.push({
      operation: input.operation,
      impact: pick(input.impact, ['uses', 'price']),
    });

    return Promise.resolve({
      kind: rules.asksFirst && ASKING.has(input.operation) ? 'ask' : 'allow',
      reason: { text: 'the test policy', credits: [], detail: { effects: [...input.effects] } },
    });
  };

  let kernelPorts: ReturnType<typeof createKernelPorts>;

  const createParts = () => {
    kernelPorts = createKernelPorts();

    const texts = createTexts({ provider, pollIntervalMs: 20_000 });
    const chores = buildChores();

    const services = [
      secrets.create({ browsers: buildTestBrowsers(), alsoKnown: new Set() }),
      threads.create({
        capability: kernelPorts.capability,
        worker: ASSISTANT.id,
        isUserMessage: (id) => id === YOU.id,
        operationsFor: (kind) => (kind === 'chores' ? ['texts.arrived'] : []),
        isKindNamed: () => true,
        wakeLimit: { times: 9 },
      }),
    ];

    return { texts, chores, features: [texts.feature, chores.feature] as const, services };
  };

  const parts = createParts();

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
  });

  clock.now = () => started.clock.now();

  const current = { host: started, parts };

  // How many threads of their own wait for a text.
  let waiting = 0;

  const act = (operation: string, input: unknown) =>
    current.host.capability().actByName(operation, input);

  // Moves the clock a second at a time, so each worker and each wait that falls due on the way ends.
  const advance = async (durationMs: number, stepMs = 1000) => {
    for (let leftMs = durationMs; leftMs > 0; leftMs -= stepMs) {
      started.clock.advance(Math.min(stepMs, leftMs));

      await waitForQuiet();
    }
  };

  const connect = async (number = '+15550100002') => {
    const connected = await act('texts.connect', {
      number,
      accountID: 'AC1234',
      keyID: 'SK1234',
      keySecret: 'pear-pear-pear',
    });

    await waitForQuiet();

    return connected;
  };

  // Has a thread set a wait for a text, as the assistant would.
  const setWait = async (match: object) => {
    const cause = [{ type: 'threads.thread', id: 'chores/recent' }];

    await current.host.write(current.parts.chores.feature, (tx) =>
      current.parts.chores.work.open(tx.wired, { id: 'chores/recent', cause: [] }),
    );

    return current.host.host
      .capability(ASSISTANT, ['threads.wait'], { cause })
      .actByName('threads.wait', { when: { on: 'texts.arrived', match } });
  };

  const readCards = async () => {
    const questions = await current.host.capability().act('kernel.questions', { state: 'open' });

    invariant(questions.kind === 'done', 'the questions read');

    return questions.value;
  };

  return {
    provider,
    rules,
    setWait,

    // What the policy was told of each action, in order.
    judged,
    clock: started.clock,
    act,
    advance,
    connect,
    you: started.capability(),
    readOwnPlaces: () =>
      current.host.host.readPorts((wired) => current.parts.texts.readOwnPlaces(wired)),
    listOffered: async () => {
      const listed = await current.host.host.readPorts((wired) =>
        current.host.capability().listOffered(wired),
      );

      return listed.map((one) => one.operation).filter((name) => name.startsWith('texts.'));
    },
    deliver: (text: DeliveredText) => {
      provider.deliver({
        to: '+15550100002',
        from: '+15550100001',
        body: 'The gate code is 5521',
        receivedAtMs: Math.floor(started.clock.now() / 1000) * 1000,
        precisionMs: 1000,
        ...text,
      });
    },

    listTexts: async (input: { from?: string; limit?: number } = {}) => {
      const listed = await current.host.capability().act('texts.list', input);

      invariant(listed.kind === 'done', `the list ended ${listed.kind}`);

      return listed.value;
    },

    // Has a thread of its own wait for a text.
    waitForText: async (match: object = {}, windowMinutes = 1) => {
      const chores = current.parts.chores;
      const threadID = `chores/${String((waiting += 1))}`;

      await current.host.write(chores.feature, (tx) =>
        chores.work.open(tx.wired, { id: threadID, cause: [] }),
      );

      const set = await current.host.host
        .capability(ASSISTANT, ['threads.wait'], {
          cause: [{ type: 'threads.thread', id: threadID }],
        })
        .actByName('threads.wait', { when: { on: 'texts.arrived', match }, windowMinutes });

      await waitForQuiet();

      return set;
    },

    // What a wait that a thread sets now is told that it just missed.
    readRecent: async (match: object = {}) => {
      const set = await setWait(match);

      const recent = z.array(z.unknown());
      const value = z.object({ recent });

      return z.object({ value }).parse(set).value.recent;
    },

    // What the threads of the chores heard.
    readHeard: async () => {
      const heard = await current.host.read(current.parts.chores.feature, (tx) =>
        current.parts.chores.readHeard(tx),
      );

      return heard.flat();
    },
    readCards,

    // Approves the one card that waits, with what you changed on it.
    approveCard: async (edits: readonly { path: string[]; value: string }[] = []) => {
      const [card] = await readCards();

      invariant(card?.description.kind === 'drawn', 'a drawn card waits');

      const answered = await act('kernel.answer', {
        questionID: card.id,
        choice: 'approve',
        seenDescriptionVersion: card.description.version,
        edits,
      });

      await waitForQuiet();

      return answered;
    },

    // Forgets the action of the newest send that began.
    forgetNewestSend: async () => {
      const log = await current.host.readOpenedLog();

      const began = log.findLast((event) => event.envelope.kind === 'texts.send-began');

      return act('kernel.forget', {
        subject: { type: 'kernel.action', id: began?.envelope.clear?.['actionID'] },
      });
    },
    countEvents: async (kind: string) => {
      const payloads = await current.host.readKindPayloads(kind);

      return payloads.length;
    },

    // How each send whose caller had stopped waiting ended.
    listNotices: () => current.host.notices.map((notice) => notice.result),
    readFailing: async () => {
      const status = await current.host.capability().act('kernel.status', {});

      return status.kind === 'done' ? status.value.failing.map((one) => one.worker) : [];
    },
    readTraces: (words: string, forget: () => Promise<unknown>) =>
      forgetAndReadTraces(current.host, { words, forget }),
    writeRestored: () =>
      current.host.writeRestored({ copyID: 'copy-1', takenAtMs: started.clock.now() }),
    crash: async () => {
      const next = createParts();

      current.host = await current.host.crash(next.features, next.services);

      current.parts = next;

      await waitForQuiet();
    },
  };
}
