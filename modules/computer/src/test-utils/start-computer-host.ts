import { onTestFinished } from 'bun:test';
import { files } from '@heynixie/files';
import { createOutsideStorage } from '@heynixie/files/test-utils';
import type { Actor, Clock, Policy } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import type { ExecStream, Guest, SpawnSpec } from '@heynixie/sandbox';
import { sandboxes } from '@heynixie/sandboxes';
import { createFakeProxies } from '@heynixie/sandboxes/test-utils';
import { threads } from '@heynixie/threads';
import { buildBench, openActionThreads } from '@heynixie/threads/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createComputer } from '../create-computer.ts';
import type { ComputerOptions } from '../types.ts';
import { createFakeDesktop } from './create-fake-desktop.ts';
import { openUserPage } from './open-user-page.ts';
import type { FakeUserPage } from './open-user-page.ts';

export const USER: Actor = { id: 'user', label: 'you' };
const ASSISTANT: Actor = { id: 'assistant', label: 'the assistant' };

const REACH = [
  'computer.browser-open',
  'computer.browser-navigate',
  'computer.browser-reload',
  'computer.browser-read',
  'computer.browser-screenshot',
  'computer.browser-scroll',
  'computer.browser-click',
  'computer.browser-fill',
  'computer.browser-download',
  'computer.browser-upload',
  'computer.browser-close',
  'computer.screenshot',
  'computer.screen-click',
  'computer.screen-type',
  'computer.screen-scroll',
  'computer.run',
  'computer.read-file',
  'computer.write-file',
  'computer.export-file',
  'computer.hand-over',
  'computer.cancel-hand-over',
  'computer.take-back',
] as const;

const saidSchema = z.object({ type: z.string(), value: z.unknown() });
const wakesSchema = z.object({ wakes: z.boolean() });
const toldSchema = z.object({ threadID: z.string(), type: z.string() });

export interface ComputerHostOptions {
  readonly policy?: Policy;
  readonly workers?: 'running';
  readonly wrapStream?: (stream: ExecStream, command: SpawnSpec) => ExecStream;
  readonly afterBrowserOpen?: (actionID: string) => Promise<void>;
  readonly beforeBrowserOpen?: () => Promise<void>;
  readonly beforeTakeOverCommit?: () => void;
  readonly computer?: Partial<ComputerOptions>;
}

// The computer on the real kernel, with the real files, sandboxes and threads services, and a desktop
// in memory.
export async function startComputerHost(options: ComputerHostOptions = {}) {
  const desktop = await createFakeDesktop();

  // Register before the host so the guest can release its sandbox while the store is open.
  // Bun retains the callback, so keep only the stack after disposal.
  const cleanup = new AsyncDisposableStack();

  cleanup.use(desktop);

  onTestFinished(cleanup.disposeAsync.bind(cleanup));

  const outside = createOutsideStorage();
  const actions = openActionThreads();

  // The running host's clock, which starts after the parts that read it.
  const running: { clock: Clock | null } = { clock: null };

  const readClock = (): Clock => {
    invariant(running.clock !== null, 'the host runs');

    return running.clock;
  };

  // Fresh instances for each host, since each use binds to one running service.
  const createParts = (changed: Partial<ComputerOptions> = {}) => {
    const service = files.create({
      storage: outside.storage,
      threadType: 'threads.thread',
      scrubBytes: (bytes) => bytes,
      uploads: [{ types: ['image/png'], maxBytes: 1_000_000 }],
    });

    const threading = threads.create({
      capability: actions.ports.capability,
      worker: ASSISTANT.id,
      isUserMessage: (id) => id === USER.id,
      operationsFor: () => [],
      isKindNamed: () => true,
      wakeLimit: { times: 4 },
      giveFiles: service.give,
    });

    const bench = buildBench({});

    const computer = createComputer({
      image: 'computer:1',
      limits: { vcpus: 2, memoryMiB: 2048, diskMiB: 8192 },
      clock: {
        now: () => readClock().now(),
        sleep: (durationMs, signal) => readClock().sleep(durationMs, signal),
      },
      readActionThread: actions.readActionThread,
      readNewsInbox: (_wired, threadID) => Promise.resolve(threadID),
      ownerName: 'marlow',
      scanText: () => null,
      pageChecks: {
        findRequestRefusal: () => null,
        findTabRefusal: () => null,
        findPictureRefusal: () => null,
      },
      readLinkAddress: () => Promise.resolve(null),
      isSiteDenied: () => Promise.resolve(false),
      solver: null,
      handBackAfterMs: 30 * 60_000,
      handOverLapsesAfterMs: 60 * 60_000,
      timeZone: () => 'Europe/Lisbon',
      ...options.computer,
      ...changed,
    });

    const operations = { ...computer.feature.operations };
    const take = operations['computer.take-over'];
    const beforeCommit = options.beforeTakeOverCommit;

    if (beforeCommit !== undefined) {
      operations['computer.take-over'] = {
        ...take,
        apply: async (tx, input, prepared) => {
          const result = await take.apply(tx, input, prepared);

          beforeCommit();

          return result;
        },
      };
    }

    const open = operations['computer.browser-open'];
    const after = options.afterBrowserOpen;
    const before = options.beforeBrowserOpen;

    if ((after !== undefined || before !== undefined) && open.send !== undefined) {
      const attempt = open.send.attempt;

      operations['computer.browser-open'] = {
        ...open,
        send: {
          ...open.send,
          attempt: async (intent, context) => {
            await before?.();

            const result = await attempt(intent, context);

            await after?.(intent.actionID);

            return result;
          },
        },
      };
    }

    const runtime = desktop.runtime;
    const wrap = options.wrapStream;

    const withStream = (guest: Guest): Guest => ({
      ...guest,
      spawn: async (command) => {
        const stream = await guest.spawn(command);

        return wrap?.(stream, command) ?? stream;
      },
    });

    const sandboxesService = sandboxes.create({
      runtime: {
        ...runtime,
        create: async (...args) => {
          const guest = await runtime.create(...args);

          return withStream(guest);
        },
        open: async (...args) => {
          const guest = await runtime.open(...args);

          return guest === null ? null : withStream(guest);
        },
      },
      guestProxies: createFakeProxies().guestProxies,
      scan: () => null,
      onFailure: () => {},
    });

    return {
      bench,
      computer,
      features: [{ ...computer.feature, operations }, bench.feature] as const,
      services: [service, sandboxesService, threading] as const,
    };
  };

  const parts = createParts();

  const testHost = await startTestHost({
    services: parts.services,
    features: parts.features,
    actors: [USER, ASSISTANT],
    ports: actions.ports,
    workers: options.workers ?? 'manual',
    ...(options.policy === undefined ? {} : { policy: options.policy }),
  });

  running.clock = testHost.clock;

  await testHost.host.writePorts(async (wired) => {
    await parts.bench.work.open(wired, { id: 'conversation', cause: [] });
    await parts.bench.work.open(wired, { id: 'allotment', cause: [] });
  });

  const buildRunning = (host: typeof testHost, started: typeof parts) => {
    const user = host.host.capability(USER, [
      'kernel.answer',
      'kernel.pause',
      'kernel.questions',
      'computer.watch',
      'computer.take-over',
      'computer.hand-back',
      'computer.read',
    ]);

    return {
      ...host,
      user,
      computer: started.computer,

      // The assistant in the conversation.
      assistant: host.host.capability(ASSISTANT, REACH, {
        cause: [{ type: 'threads.thread', id: 'conversation' }],
      }),

      // The assistant in a second thread.
      allotment: host.host.capability(ASSISTANT, REACH, {
        cause: [{ type: 'threads.thread', id: 'allotment' }],
      }),

      // The assistant in other work.
      elsewhere: host.host.capability(ASSISTANT, REACH, { cause: [] }),

      // Approves the one open question.
      approve: async () => {
        const read = await user.act('kernel.questions', { state: 'open' });

        invariant(read.kind === 'done', 'the open questions are read');

        const [question] = read.value;

        invariant(question?.description.kind === 'drawn', 'a question is open');

        return user.act('kernel.answer', {
          questionID: question.id,
          choice: 'approve',
          seenDescriptionVersion: question.description.version,
        });
      },

      // Ends a thread, as the feature that opened it does when its work is done.
      finishThread: (threadID: 'allotment' | 'conversation') =>
        host.host.writePorts((wired) => started.bench.work.finish(wired, threadID)),

      // The types of the messages that one thread got, oldest first.
      readTold: async (threadID: 'allotment' | 'conversation'): Promise<readonly string[]> => {
        const log = await host.readOpenedLog();

        return log
          .filter((event) => event.envelope.kind === 'threads.delivered')
          .map((event) => toldSchema.parse(event.envelope.clear))
          .filter((told) => told.threadID === threadID)
          .map((told) => told.type);
      },

      // What the threads heard of the desktop, oldest first.
      readHeard: async () => {
        const log = await host.readOpenedLog();

        return log
          .filter((event) => event.envelope.kind === 'threads.delivered')
          .map((event) => {
            const said = saidSchema.parse(JSON.parse(event.texts[0] ?? ''));
            const wakes = wakesSchema.parse(event.envelope.clear).wakes;

            return { type: said.type, value: said.value, wakes };
          });
      },

      // Opens the page of the user that shows the live view.
      openPage: async (request: { readonly preview?: true } = {}): Promise<FakeUserPage> => {
        const watched = await user.act('computer.watch', request);

        invariant(watched.kind === 'done', 'the live view opens');

        return openUserPage(started.computer.watch, watched.value);
      },
    };
  };

  return {
    ...buildRunning(testHost, parts),
    desktop,
    outside,

    // Starts nixie again on the same store and the same desktop, with the options that changed. A new
    // image makes the desktop move.
    restartComputer: async (changed: Partial<ComputerOptions> = {}, rebuild = false) => {
      const next = createParts(changed);

      await desktop[Symbol.asyncDispose]();

      const [feature, bench] = next.features;

      const projections = rebuild
        ? feature.projections.map((projection) => ({
            ...projection,
            version: projection.version + 1,
          }))
        : feature.projections;

      const host = await testHost.restart([{ ...feature, projections }, bench], next.services);

      return buildRunning(host, next);
    },
  };
}
