import { createKernelPorts } from '@heynixie/kernel';
import type { ReadTx, WriteTx } from '@heynixie/kernel';
import { startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { secrets, withSecrets } from '@heynixie/secrets';
import { buildTestBrowsers } from '@heynixie/secrets/test-utils';
import { threads } from '@heynixie/threads';
import { buildBench } from '@heynixie/threads/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { SEND_WAIT_MS } from '../constants.ts';
import { createCoding } from '../create-coding.ts';
import type { CodingScope } from '../types.ts';
import { createStandInService } from './create-stand-in-service.ts';
import type { StandInService } from './create-stand-in-service.ts';

interface HeardMessage {
  readonly value: unknown;
  readonly isWaking: boolean;
}

interface OpenCard {
  readonly operation: string;
  readonly destinations: unknown;
}

export interface CodingHost {
  readonly outside: StandInService;

  // Changes the wake limit while the host runs.
  readonly setWakeLimit: (rounds: number) => void;

  // Moves the time on, and lets the sends that came due end.
  readonly advance: (durationMs: number) => Promise<void>;

  // Calls an operation as a step of a thread, or as you for null.
  readonly callAs: (threadID: string | null, name: string, input: object) => Promise<unknown>;

  // Calls it as callAs does, for an outcome that doesn't come in time, so the call gives up its wait.
  readonly sendAs: (threadID: string | null, name: string, input: object) => Promise<unknown>;

  // Calls it as callAs does, and gives the value of a call that is done.
  readonly readAs: (threadID: string | null, name: string, input: object) => Promise<unknown>;

  // Connects a service that offers studio/default and attic/default.
  readonly connect: (input?: object) => Promise<unknown>;

  // Starts a session named Fix the gate, and gives its ID.
  readonly start: (threadID: string | null, input?: object) => Promise<string>;

  // Finds the one session of the service with this name, and joins it.
  readonly join: (threadID: string | null, name: string, input?: object) => Promise<string>;

  // Answers the open question about an operation.
  readonly answerQuestion: (operation: string, choice: string) => Promise<void>;

  readonly runWorker: (name: string) => Promise<number | null>;
  readonly openThread: (id: string, startedBy?: string) => Promise<void>;
  readonly endThread: (id: string) => Promise<void>;

  // Delivers a message to the thread that no session sent.
  readonly tellThread: (id: string, key: string) => Promise<void>;

  // What the sessions told the thread, oldest first.
  readonly readHeard: (threadID: string) => Promise<readonly HeardMessage[]>;

  // The ID of a session at work, for one whose start gave none yet.
  readonly readSessionID: (name: string) => Promise<string>;
  readonly readLoggedText: () => Promise<string>;

  // Every call that the rules judged, in order.
  readonly judged: readonly OpenCard[];

  // Starts nixie again over the same store, with nothing held in memory.
  readonly restart: () => Promise<void>;
  readonly crash: () => Promise<void>;
}

const HELPER = { id: 'helper', label: 'Helper' };

const HELPER_OPERATIONS = [
  'coding.start',
  'coding.read',
  'coding.steer',
  'coding.choose',
  'coding.message',
  'coding.stop',
  'coding.watch',
  'coding.list',
  'coding.find-sessions',
] as const;

const listed = z.object({ codingID: z.string(), name: z.string() });
const listing = z.object({ sessions: z.array(listed) });

const question = z.object({
  id: z.string(),
  operation: z.string(),
  description: z.object({ version: z.string() }),
});

const questions = z.array(question);
const begun = z.object({ codingID: z.string() });

interface CodingHostOptions {
  readonly askOnMenuChoice?: boolean;
}

// Starts the feature on the kernel's test host with the stand-in service, one thread named home and a
// wake limit of 2.
export function startCodingHost(options?: CodingHostOptions): Promise<CodingHost> {
  return startCodingHostWithRows(options);
}

interface CodingHostWithRows extends CodingHost {
  readonly readCoding: <T>(work: (tx: ReadTx<CodingScope>) => Promise<T>) => Promise<T>;
  readonly writeCoding: <T>(work: (tx: WriteTx<CodingScope>) => Promise<T>) => Promise<T>;
  readonly rebuild: () => Promise<void>;
}

export async function startCodingHostWithRows(
  options: CodingHostOptions = {},
): Promise<CodingHostWithRows> {
  let kernelPorts: ReturnType<typeof createKernelPorts>;
  const outside = createStandInService();
  const limit = { rounds: 2 };

  const createParts = () => {
    kernelPorts = createKernelPorts();

    const bench = buildBench({ runStep: () => Promise.resolve() });
    const secretsService = secrets.create({ browsers: buildTestBrowsers(), alsoKnown: new Set() });

    const threading = threads.create({
      capability: kernelPorts.capability,
      worker: HELPER.id,
      isUserMessage: (id) => id === 'owner',
      operationsFor: () => [],
      isKindNamed: () => true,
      wakeLimit: { times: 4 },
    });

    const coding = createCoding({
      service: outside.service,
      wakeLimit: () => Promise.resolve(limit.rounds),
      readRecord: threading.readRecord,
    });

    return { bench, secretsService, threading, coding };
  };

  const first = createParts();
  const judged: OpenCard[] = [];

  const testHost = await startTestHost({
    get ports() {
      return kernelPorts;
    },
    features: [first.coding.feature, first.bench.feature],
    services: [first.secretsService, first.threading],
    actors: [{ id: 'owner', label: 'Owner' }, HELPER],
    policy: (_wired, input) => {
      if (input.check.kind !== 'attempt') {
        judged.push({ operation: input.operation, destinations: input.impact.destinations });
      }

      const ask =
        options.askOnMenuChoice === true &&
        input.operation === 'coding.choose' &&
        input.check.kind === 'new' &&
        input.impact.changesData;

      return Promise.resolve({
        kind: ask ? 'ask' : 'allow',
        reason: { text: 'the test policy', credits: [] },
      });
    },
    network: withSecrets(
      {
        localOrigins: new Set<string>(),
        fetch: () => Promise.reject(new Error('the stand-in needs no network')),
        connect: () => Promise.reject(new Error('the stand-in needs no network')),
      },
      first.secretsService.unsealing,
    ),
  });

  const running = { ...first, host: testHost, you: testHost.capability() };

  const openThread = (id: string, startedBy?: string) => {
    const starter = startedBy === undefined ? {} : { startedBy };

    return running.host.host.writePorts((wired) =>
      running.bench.work.open(wired, { id, cause: [], ...starter }),
    );
  };

  await openThread('home');

  const callAs = (threadID: string | null, name: string, input: object) => {
    const caller =
      threadID === null
        ? running.you
        : running.host.host.capability(HELPER, HELPER_OPERATIONS, {
            cause: [{ type: 'threads.thread', id: threadID }],
          });

    return caller.actByName(name, input);
  };

  const sendAs = async (threadID: string | null, name: string, input: object) => {
    const sent = callAs(threadID, name, input);

    await waitForQuiet();

    testHost.clock.advance(SEND_WAIT_MS);

    return sent;
  };

  const readAs = async (threadID: string | null, name: string, input: object) => {
    const result = await callAs(threadID, name, input);

    invariant(result.kind === 'done', `${name} is done, and was ${JSON.stringify(result)}`);

    return result.value;
  };

  const startAs = async (threadID: string | null, input: object) => {
    const value = await readAs(threadID, 'coding.start', input);

    return begun.parse(value).codingID;
  };

  const startNext = async (how: 'restart' | 'crash' | 'rebuild') => {
    const next = createParts();
    const feature = next.coding.feature;

    const coding =
      how === 'rebuild'
        ? {
            ...feature,
            projections: feature.projections.map((projection) => ({
              ...projection,
              version: projection.version + 1,
            })),
          }
        : feature;

    const host = await running.host[how === 'crash' ? 'crash' : 'restart'](
      [coding, next.bench.feature],
      [next.secretsService, next.threading],
    );

    Object.assign(running, next, { host, you: host.capability() });
  };

  return {
    outside,
    setWakeLimit: (rounds) => {
      limit.rounds = rounds;
    },
    advance: async (durationMs) => {
      testHost.clock.advance(durationMs);

      await waitForQuiet();
    },
    judged,
    callAs,
    sendAs,
    readAs,
    connect: (input = {}) =>
      callAs(null, 'coding.connect', {
        url: 'https://coding.example',
        key: 'pear-pear-pear-pear',
        principal: 'nixie',
        targets: ['studio/default', 'attic/default'],
        ...input,
      }),
    start: (threadID, input = {}) =>
      startAs(threadID, {
        name: 'Fix the gate',
        brief: 'Make the gate close.',
        repo: { url: 'https://code.example/garden/gate.git', ref: 'main' },
        ...input,
      }),
    join: async (threadID, name, input = {}) => {
      const value = await readAs(threadID, 'coding.find-sessions', {});

      const session = listing.parse(value).sessions.find((row) => row.name === name);

      return startAs(threadID, {
        name,
        brief: 'Keep an eye on it.',
        session: session?.codingID,
        ...input,
      });
    },
    answerQuestion: async (operation, choice) => {
      const open = await readAs(null, 'kernel.questions', { state: 'open' });

      const asked = questions.parse(open).find((listedCard) => listedCard.operation === operation);

      await readAs(null, 'kernel.answer', {
        questionID: asked?.id,
        choice,
        seenDescriptionVersion: asked?.description.version,
      });
    },
    runWorker: (name) => running.host.runWorker(name),
    openThread,
    endThread: async (id) => {
      await running.host.host.writePorts((wired) => running.bench.work.finish(wired, id));
    },
    tellThread: async (id, key) => {
      await running.host.host.writePorts((wired) =>
        running.bench.messages.deliver(wired, id, 'text', {
          key,
          value: { text: 'How is the garden?' },

          wake: true,
        }),
      );
    },
    readHeard: async (threadID) => {
      const messages = await running.host.read(running.bench.feature, (tx) =>
        running.bench.work.readRecord(tx.wired, threadID, { limit: 100 }),
      );

      return messages
        .filter((message) => message.sender === 'coding')
        .map((message) => ({ value: message.value, isWaking: message.wakesAtMs !== null }));
    },
    readCoding: (work) => running.host.read(running.coding.feature, work),
    writeCoding: (work) => running.host.write(running.coding.feature, work),
    rebuild: () => startNext('rebuild'),
    readLoggedText: async () => {
      const events = await running.host.readOpenedLog();

      return JSON.stringify(events);
    },
    readSessionID: async (name) => {
      const value = await readAs(null, 'coding.list', {});

      const session = listing.parse(value).sessions.find((row) => row.name === name);

      invariant(session !== undefined, 'nixie has a session with this name');

      return session.codingID;
    },
    restart: () => startNext('restart'),
    crash: () => startNext('crash'),
  };
}
