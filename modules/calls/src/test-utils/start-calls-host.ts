import { agent, createModelWords } from '@heynixie/agent';
import { buildFakeFiles, buildScriptedProvider } from '@heynixie/agent/test-utils';
import { allowAll, createKernelPorts } from '@heynixie/kernel';
import type { SubjectRef } from '@heynixie/kernel';
import { createTestPassNetwork, startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { secrets } from '@heynixie/secrets';
import { buildTestBrowsers } from '@heynixie/secrets/test-utils';
import { findAskingThread, text, threads } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createCalls } from '../create-calls.ts';
import { CALL_MESSAGE_TYPES } from '../messages/call-message-types.ts';
import type { CallParent, CallsOptions, ChatLine, RingParent } from '../types.ts';
import { buildTestGarden } from './build-test-garden.ts';
import { createScriptedSpeech } from './create-scripted-speech.ts';
import { createTestPaid } from './create-test-paid.ts';
import { createTestSocket } from './create-test-socket.ts';
import { openTestTools } from './open-test-tools.ts';

type CallOperation = keyof ReturnType<typeof createCalls>['feature']['operations'];

const openedCall = z.object({ callID: z.string() });
const listedCall = z.looseObject({ endedBy: z.string().nullable() });
const callList = z.object({ calls: z.array(listedCall) });
const START_MS = Date.parse('2031-03-05T12:00:00Z');

export const GARDEN_CHAT = 'garden-chat';
export const PRUNING = 'pruning';

interface World {
  // Whether what others do as a call ends goes wrong.
  failsAtEnd: boolean;

  // Whether a rule denies the speech service.
  deniesSpeech: boolean;

  // How many browsers have notifications on.
  ringable: number;

  // The agent that a new call rings.
  agentID: string;

  // Why no call that the user starts, and no ring, can belong to what is asked for, or null when
  // one can.
  parentRefusal: Exclude<CallParent, { readonly kind: 'found' }> | null;
  ringRefusal: Exclude<RingParent, { readonly kind: 'found' }> | null;
  quietEndMs: number | null;
  chat: readonly ChatLine[];
  addedInstructions: string | null;
  readonly lockedSessions: Set<string>;
}

// Calls on the real kernel, threads, asks and secrets, with a speech service, a record of
// the costs and notifications that the test plays.
export async function startCallsHost() {
  let kernelPorts: ReturnType<typeof createKernelPorts>;
  const speech = createScriptedSpeech();
  const paid = createTestPaid();
  const summaries = buildScriptedProvider();
  const network = createTestPassNetwork();

  const rings: { readonly link: string; readonly endsAtMs: number; readonly cause: SubjectRef }[] =
    [];

  const logged: string[] = [];
  const ends: string[] = [];
  const reports: Parameters<CallsOptions['postReport']>[1][] = [];
  const openings: Parameters<CallsOptions['readOpening']>[1][] = [];

  const world: World = {
    failsAtEnd: false,
    deniesSpeech: false,
    ringable: 1,
    agentID: 'gardener',
    parentRefusal: null,
    ringRefusal: null,
    quietEndMs: null,
    chat: [],
    addedInstructions: null,
    lockedSessions: new Set<string>(),
  };

  const createParts = () => {
    kernelPorts = createKernelPorts();

    const garden = buildTestGarden();
    const provider = speech.buildService();

    const calls = createCalls({
      speech: provider.service,
      clock: {
        now: () => running.host.clock.now(),
        sleep: (durationMs, signal) => running.host.clock.sleep(durationMs, signal),
      },
      log: (name) => {
        logged.push(name);
      },
      threadSubjectType: 'garden.thread',
      agentSubjectType: 'garden.agent',

      // Each garden thread is its own agent's inbox.
      resolveCallParent: (_wired, ask) =>
        Promise.resolve(
          world.parentRefusal ?? {
            kind: 'found',
            threadID: ask.threadID,
            agentID: world.agentID,
            agentInboxID: ask.threadID,
          },
        ),
      resolveRingParent: (_wired, action) => {
        const threadID = findAskingThread(action.cause);

        if (world.ringRefusal !== null || threadID === null) {
          return Promise.resolve(world.ringRefusal ?? { kind: 'no-thread' });
        }

        return Promise.resolve({
          kind: 'found',
          threadID,
          agentID: world.agentID,
          agentInboxID: threadID,
        });
      },
      linkThread: (threadID) => `/threads/${threadID}`,
      postReport: async (wired, report) => {
        reports.push(report);

        await garden.messages.deliver(wired, report.threadID, 'text', {
          key: report.key,
          value: { text: report.text },

          wake: report.wakeInboxIDs.includes(report.threadID),
        });
      },
      readShortID: () => Promise.resolve(null),
      ownerName: 'robin',
      isOwner: (actor) => actor.id === 'owner',
      openTools: openTestTools,
      wordLateResult: (_wired, message) => {
        if (CALL_MESSAGE_TYPES.brief.is(message)) {
          return Promise.resolve(message.value?.text ?? null);
        }

        const words = text.is(message) ? (message.value?.text ?? null) : message.type;

        return Promise.resolve(words);
      },
      renderInstructions: () => Promise.resolve('Talk like a gardener.'),
      readOpening: (_wired, query) => {
        openings.push(query);

        return Promise.resolve({
          addedInstructions: world.addedInstructions,
          chat: world.chat,
        });
      },
      pickSessionID: (cause) => cause.find((one) => one.type === 'garden.session')?.id ?? null,
      isSessionOpen: (_wired, sessionID) => Promise.resolve(!world.lockedSessions.has(sessionID)),
      countRingable: () => Promise.resolve(world.ringable),
      ring: (_wired, ring) => {
        rings.push(ring);

        return Promise.resolve();
      },
      readQuietEndMs: () => Promise.resolve(world.quietEndMs),
      paid: paid.paid,
      onCallEnd: (_wired, callID) => {
        if (world.failsAtEnd) {
          return Promise.reject(new Error('the shed is locked'));
        }

        ends.push(callID);

        return Promise.resolve();
      },
    });

    const small = {
      kind: 'ready',
      provider: 'greenhouse',
      choice: { provider: 'greenhouse', model: 'sprout-1', effort: 'low' },
      profile: null,
      model: 'sprout-1',
      contextWindow: 100_000,
      reaches: [{ origin: 'https://models.garden.test' }],
      send: () => Promise.reject(new Error('the scripted model sends nothing')),
    } as const;

    const threading = threads.create({
      capability: kernelPorts.capability,
      worker: 'assistant',
      isUserMessage: (id) => id === 'owner',
      operationsFor: (kind) =>
        kind === 'calls'
          ? [
              'garden.dig',
              'garden.hoe',
              'garden.look',
              'garden.sow',
              'garden.graft',
              'calls.goodbye',
              'calls.list',
            ]
          : [],
      isKindNamed: () => true,
      wakeLimit: { times: 20 },
    });

    const services = [
      threading,
      agent.create({
        harness: () => summaries.provider,
        model: {
          readModel: () => Promise.resolve(small),
          asks: { readModel: () => Promise.resolve(small) },
        },
        scrubber: { scrubText: (words) => words, scanText: () => null },
        startsLoaded: 'all',
        surfaces: [],
        readContext: () => Promise.resolve([]),
        words: createModelWords({
          readZone: () => Promise.resolve('UTC'),
          files: buildFakeFiles(),
        }),
        files: buildFakeFiles(),
        ownerName: 'Robin',
        appVersion: '2.0.0',
        outage: null,
      }),
      secrets.create({ browsers: buildTestBrowsers(), alsoKnown: new Set() }),
    ];

    return {
      garden,
      calls,
      threading,
      accounts: provider.accounts,
      features: [calls.feature, garden.feature, provider.accounts.feature] as const,
      services,
    };
  };

  const first = createParts();

  const running = {
    ...first,
    host: await startTestHost({
      get ports() {
        return kernelPorts;
      },
      features: first.features,
      services: first.services,
      actors: [
        { id: 'owner', label: 'you' },
        { id: 'assistant', label: 'the assistant' },
      ],
      startMs: START_MS,
      workers: 'running',
      network: network.network,
      policy: (_wired, input) => {
        const isDenied =
          world.deniesSpeech &&
          input.impact.destinations.some((place) => place.id === 'speech.test');

        return isDenied
          ? Promise.resolve({ kind: 'deny', reason: { text: 'a rule denies it', credits: [] } })
          : allowAll();
      },
    }),
  };

  await running.host.write(running.garden.feature, async (tx) => {
    await running.garden.work.open(tx.wired, { id: GARDEN_CHAT, cause: [] });
    await running.garden.work.open(tx.wired, { id: PRUNING, cause: [] });
  });

  await waitForQuiet();

  const actAs = async (
    cause: SubjectRef,
    operation: CallOperation | 'kernel.forget',
    input: object,
  ) => {
    const capability =
      cause.type === 'threads.thread'
        ? running.host.host.capability({ id: 'assistant', label: 'the assistant' }, [operation], {
            cause: [cause],
          })
        : running.host.capability(undefined, { cause: [cause] });

    const result = await capability.actByName(operation, input);

    await waitForQuiet();

    if (result.kind === 'done') {
      return result.value;
    }

    return result.kind === 'refused' ? { refused: result.refusal } : { kind: result.kind };
  };

  // Acts as a tab of a signed-in browser, unless the test names a thread's own.
  const act = (operation: CallOperation | 'kernel.forget', input: object, sessionID = 'desk') =>
    actAs({ type: 'garden.session', id: sessionID }, operation, input);

  const actAsThread = (threadID: string, operation: CallOperation, input: object) =>
    actAs({ type: 'threads.thread', id: threadID }, operation, input);

  const pass = async (durationMs: number) => {
    for (let passed = 0; passed < durationMs; passed += 500) {
      running.host.clock.advance(Math.min(500, durationMs - passed));

      await waitForQuiet();
    }
  };

  // Opens the sound of a call as the tab's page does.
  const join = async (callID: string) => {
    const browser = createTestSocket();
    const handlers = running.calls.sound.open({ callID }, browser.socket);

    await waitForQuiet();

    return { ...browser, ...handlers };
  };

  const readSession = (index = -1) => {
    const session = speech.sessions.at(index);

    invariant(session !== undefined, 'the call opened no speech session');

    return session;
  };

  const start = async (tabID = 'tab-one-1', threadID = GARDEN_CHAT) => {
    const call = await act('calls.start', { tabID, threadID });

    return openedCall.parse(call).callID;
  };

  // Forgets the subject as the user does.
  const forget = async (subject: SubjectRef) => {
    const forgotten = await running.host.capability().actByName('kernel.forget', { subject });

    invariant(forgotten.kind === 'done', `the forget was ${forgotten.kind}`);

    await waitForQuiet();
  };

  const listCalls = async () => {
    const listed = await act('calls.list', {});

    return callList.parse(listed).calls;
  };

  return {
    world,
    speech,
    paid,
    rings,

    // Each call that others heard the end of, in order.
    ends,

    // Each entry that calls posted to a thread, and each opening that a call read.
    reports,
    openings,

    // The name of each line that calls wrote to the log.
    logged,
    network,
    act,
    actAsThread,
    endForAgent: (retiring: SubjectRef) =>
      running.host.host.writePorts((wired) =>
        running.calls.endForAgent(wired, retiring, running.threading.readCause),
      ),

    // Moves the clock half a second at a time, so each wait ends at its own time.
    pass,
    settle: () => waitForQuiet(),

    // Moves the clock at once, so what comes next is read before any worker wakes.
    jump: (durationMs: number) => {
      running.host.clock.advance(durationMs);
    },
    now: () => running.host.clock.now(),
    listTold: () => running.garden.told,
    scriptSummary: (words: string) => {
      summaries.push({ text: words });
    },

    // The model gives these words only once the gate that it returns resolves.
    holdSummary: (words: string) => {
      const gate = Promise.withResolvers<void>();

      summaries.push({ text: words, gate: gate.promise });

      return gate;
    },
    listSummaryRequests: () => summaries.requests,

    // What the model was last asked to sum up.
    readSummaryPrompt: () => {
      const message = summaries.requests.at(-1)?.messages.at(-1);

      invariant(message?.role === 'user', 'the model was asked for a summary');

      return message.text;
    },

    // What the thread reads of the tool that rings.
    readRingDescription: async () => {
      const capability = running.host.capability(undefined, {
        cause: [{ type: 'threads.thread', id: GARDEN_CHAT }],
      });

      const offered = await running.host.read(running.garden.feature, (tx) =>
        capability.listOffered(tx.wired),
      );

      return offered.find((listing) => listing.operation === 'calls.ring')?.description;
    },

    // Keeps the key, since no call starts without it, and sets the price of a minute.
    connect: async () => {
      await act('calls.allow', { connectionID: 'studio' });
      await act('calls.change', { connectionID: 'studio', dollarsPerMinute: 0.25 });
    },
    disconnect: async (id: string) => {
      const removed = await running.host.write(running.garden.feature, async (tx) => {
        const account = await running.accounts.resolve(tx.wired, 'studio');

        if (account === null) {
          return false;
        }

        await running.calls.endForGrant(tx.wired, account.grantID, { id, label: id });

        return running.accounts.disconnect(tx.wired, 'studio');
      });

      await waitForQuiet();

      return removed;
    },
    join,
    readSession,
    start,

    // A call that the user talks on: the tab joined, and the speech service is ready.
    startLive: async () => {
      const callID = await start();
      const browser = await join(callID);

      return { callID, browser, session: readSession() };
    },
    ring: async (reason = 'The frost comes tonight.', threadID = GARDEN_CHAT) => {
      const rung = await actAsThread(threadID, 'calls.ring', { reason });

      return openedCall.parse(rung).callID;
    },
    listCalls,

    // Who ended the newest call, or null while it goes on.
    readEndedBy: async () => {
      const calls = await listCalls();

      return calls[0]?.endedBy;
    },
    deliverText: async (threadID: string, words: string) => {
      await running.host.write(running.garden.feature, (tx) =>
        running.garden.messages.deliver(tx.wired, threadID, 'text', {
          key: words,
          value: { text: words },

          wake: true,
        }),
      );

      await waitForQuiet();
    },

    // Forgets the message that says these words, as the user does.
    forgetMessage: async (words: string) => {
      const events = await running.host.readOpenedLog();

      const found = events.find(
        (event) =>
          event.envelope.subject.type === 'threads.message' &&
          JSON.stringify(event).includes(words),
      );

      invariant(found !== undefined, 'the log holds the words');

      await forget(found.envelope.subject);
    },
    forget,

    // Forgets the action that a tool request of a call ran.
    forgetToolAction: async (operation: string) => {
      const events = await running.host.readOpenedLog();

      const action = events.findLast(
        (event) =>
          event.envelope.kind === 'kernel.action-started' &&
          event.envelope.clear['operation'] === operation,
      );

      invariant(action !== undefined, 'the tool request ran an action');

      await forget(action.envelope.subject);

      return events
        .findLast((event) => event.envelope.kind === 'calls.tool-used')
        ?.envelope.references.some(
          (ref) =>
            ref.role === 'quotes' &&
            ref.target.type === 'kernel.action' &&
            ref.target.id === action.envelope.subject.id,
        );
    },

    // Whether the log still holds the words.
    readIsKept: async (words: string) => {
      const events = await running.host.readOpenedLog();

      return JSON.stringify(events).includes(words);
    },

    // A bed whose label a tool of the call can read.
    plantBed: (words: string) =>
      running.host.write(running.garden.feature, (tx) => running.garden.plant(tx, words)),
    readPorts: () =>
      running.host.read(running.garden.feature, async (tx) => ({
        isCallLive: await running.calls.isCallLive(tx.wired),
        callSession: await running.calls.readCallSession(tx.wired),
      })),
    readAskingCall: (threadID: string) =>
      running.host.read(running.garden.feature, (tx) =>
        running.calls.readAskingCall(tx.wired, {
          cause: [{ type: 'threads.thread', id: threadID }],
        }),
      ),
    isRinging: (callID: string) =>
      running.host.read(running.garden.feature, (tx) =>
        running.calls.isRinging(tx.wired, { type: 'calls.call', id: callID }),
      ),
    noteRung: async (callID: string, reached: number) => {
      await running.host.write(running.garden.feature, (tx) =>
        running.calls.noteRung(tx.wired, { cause: { type: 'calls.call', id: callID }, reached }),
      );

      await waitForQuiet();
    },
    endSession: async (sessionID: string) => {
      await running.host.write(running.garden.feature, (tx) =>
        running.calls.handleSessionEnd(tx.wired, sessionID),
      );

      await waitForQuiet();
    },
    restart: async (how: 'crash' | 'restart') => {
      const next = createParts();

      running.host = await running.host[how](next.features, next.services);

      Object.assign(running, next);

      await waitForQuiet();
    },
  };
}
