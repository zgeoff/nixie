import { defineFeature } from '@heynixie/kernel';
import type { SubjectRef } from '@heynixie/kernel';
import { createTestPassNetwork, startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { secrets } from '@heynixie/secrets';
import { createNotifications } from '../create-notifications.ts';
import type { CallPorts, Ring, WaitingItem } from '../types.ts';
import { createTestBrowser } from './create-test-browser.ts';

export const PUSH_ORIGIN = 'https://push.example.test';
export const OTHER_PUSH_ORIGIN = 'https://other-push.example.test';
export const NIXIE_ORIGIN = 'https://nixie.example.org';
const START_MS = Date.parse('2031-03-05T12:00:00Z');

export interface NotificationsHostOptions {
  readonly startMs?: number;
  readonly origin?: null;
  readonly batchSeconds?: number;
  readonly presenceSeconds?: number;

  // Whether a push asks the user first. By default it goes out.
  readonly asksForPush?: true;
}

// What the test decides, and what the calls heard.
interface World {
  // What waits. The first of the two sources lists the beds, and the second the paths.
  beds: WaitingItem[];
  paths: WaitingItem[];
  nextAtMs: number | null;
  isSourceBroken: boolean;
  shownAtMs: number | null;
  readonly endedSessions: Set<string>;
  readonly lockedSessions: Set<string>;
  isCallLive: boolean;
  isRinging: boolean;
  readonly rung: { readonly cause: SubjectRef; readonly reached: number }[];

  // Runs each time the feature asks when a page was last on screen.
  onShownRead: () => void;

  // What the push service waits for before its answer arrives.
  beforeAnswer: () => Promise<void>;
}

interface NewBed {
  readonly id: string;
  readonly level?: WaitingItem['level'];
  readonly sinceMs?: number;
}

type TestBrowser = ReturnType<typeof createTestBrowser>;

// The feature on the real kernel with its worker running, a garden whose beds and paths wait, and a push
// service that records what reaches it.
export async function startNotificationsHost(options: NotificationsHostOptions = {}) {
  const passNetwork = createTestPassNetwork();
  const posted: { url: string; body: Uint8Array; headers: Headers }[] = [];
  const lines: string[] = [];

  const world: World = {
    beds: [],
    paths: [],
    nextAtMs: null,
    isSourceBroken: false,
    shownAtMs: null,
    endedSessions: new Set(),
    lockedSessions: new Set(),
    isCallLive: false,
    isRinging: true,
    rung: [],
    onShownRead: () => {},
    beforeAnswer: () => Promise.resolve(),
  };

  const calls: CallPorts = {
    isLive: () => Promise.resolve(world.isCallLive),
    isRinging: () => Promise.resolve(world.isRinging),
    onRung: (_wired, rung) => {
      world.rung.push(rung);

      return Promise.resolve();
    },
  };

  const buildSource = (name: 'beds' | 'paths') => ({
    wakesOn: ['garden.bed'],
    read: () =>
      world.isSourceBroken
        ? Promise.reject(new Error('the garden gate is stuck'))
        : Promise.resolve({ items: world[name], nextAtMs: world.nextAtMs }),
  });

  const createParts = () => ({
    garden: buildGarden(),
    secretsService: secrets.create({ alsoKnown: new Set() }),
    notifications: createNotifications({
      sources: [buildSource('beds'), buildSource('paths')],
      origin: options.origin === null ? null : NIXIE_ORIGIN,
      readZone: () => Promise.resolve('UTC'),
      batchSeconds: options.batchSeconds ?? 30,
      presenceSeconds: options.presenceSeconds ?? 120,
      pickSessionID: (cause) => cause.find((one) => one.type === 'garden.session')?.id ?? null,
      isSessionLive: (_wired, sessionID) => Promise.resolve(!world.endedSessions.has(sessionID)),
      hasLock: (_wired, sessionID) => Promise.resolve(world.lockedSessions.has(sessionID)),
      readLastShownAtMs: () => {
        world.onShownRead();

        return world.shownAtMs;
      },
      calls,
    }),
  });

  const first = createParts();

  const running = {
    ...first,
    host: await startTestHost({
      features: [first.notifications.feature, first.garden],
      services: [first.secretsService],
      startMs: options.startMs ?? START_MS,
      workers: 'running',
      network: {
        fetch: async (pass, url, init) => {
          const reply = await passNetwork.network.fetch(pass, url, init);

          posted.push({
            url,
            body: init?.body instanceof Uint8Array ? init.body : new Uint8Array(),
            headers: new Headers(init?.headers),
          });

          await world.beforeAnswer();

          return reply;
        },
        connect: passNetwork.network.connect,
      },
      log: (event, fields) => {
        lines.push(JSON.stringify([event, fields]));
      },
      policy: (_wired, input) =>
        Promise.resolve({
          kind:
            options.asksForPush === true &&
            input.operation === 'notifications.push' &&
            input.check.kind === 'new'
              ? 'ask'
              : 'allow',
          reason: { text: 'the garden rules', credits: [] },
        }),
    }),
  };

  await waitForQuiet();

  const touchBeds = async () => {
    await running.host.write(running.garden, (tx) =>
      tx.append({ kind: 'garden.bed-changed', subject: tx.newSubject('garden.bed') }),
    );

    await waitForQuiet();
  };

  const startNext = async (how: 'crash' | 'restart') => {
    const next = createParts();

    running.host = await running.host[how](
      [next.notifications.feature, next.garden],
      [next.secretsService],
    );

    Object.assign(running, next);

    await waitForQuiet();
  };

  const actAs = async (sessionID: string | null, operation: string, input: object) => {
    const cause = sessionID === null ? [] : [{ type: 'garden.session', id: sessionID }];

    const result = await running.host.capability(undefined, { cause }).actByName(operation, input);

    await waitForQuiet();

    return result;
  };

  return {
    world,
    lines,
    posted,

    // How the push service answers each request, 201 by default.
    answers: passNetwork.answers,
    crash: () => startNext('crash'),
    restart: () => startNext('restart'),

    // Passes the second in which a round decides on a notice, and stops nixie before its pushes go. A
    // round asks once to look, and once more in the write that decides.
    stopWhenDecided: async () => {
      const stopping: Promise<unknown>[] = [];
      const asked = { count: 0 };

      world.onShownRead = () => {
        asked.count += 1;

        if (asked.count === 2) {
          stopping.push(running.host.host.stop({ graceMs: 0 }));
        }
      };

      running.host.clock.advance(1000);

      await waitForQuiet();

      await Promise.all(stopping);

      world.onShownRead = () => {};
    },
    actAs,
    createBrowser: (pushOrigin = PUSH_ORIGIN) => createTestBrowser(pushOrigin),
    turnOn: (sessionID: string, browser: TestBrowser) =>
      actAs(sessionID, 'notifications.turn-on', browser.registration),
    read: async (sessionID: string | null) => {
      const result = await actAs(sessionID, 'notifications.read', {});

      return result.kind === 'done' ? result.value : result;
    },

    // Has one more thing wait, since now unless the test says when.
    addBed: async (bed: NewBed) => {
      world.beds.push({
        subject: { type: 'garden.bed', id: bed.id },
        sinceMs: bed.sinceMs ?? running.host.clock.now(),
        level: bed.level ?? 'alert',
      });

      await touchBeds();
    },
    removeBed: async (id: string) => {
      world.beds = world.beds.filter((bed) => bed.subject.id !== id);

      await touchBeds();
    },
    touchBeds,

    // Moves the clock a second at a time, so each worker wakes at its own time.
    pass: async (seconds: number) => {
      for (let second = 0; second < seconds; second += 1) {
        running.host.clock.advance(1000);

        await waitForQuiet();
      }
    },

    // Moves the clock in one step, for a long stretch in which nothing is due.
    skip: async (durationMs: number) => {
      running.host.clock.advance(durationMs);

      await waitForQuiet();
    },
    now: () => running.host.clock.now(),
    listReceived: (browser: TestBrowser) =>
      posted
        .filter((one) => one.url === browser.registration.endpoint)
        .map((one) => browser.readPush(one.body)),
    endSession: async (sessionID: string) => {
      world.endedSessions.add(sessionID);

      await running.host.write(running.garden, (tx) =>
        running.notifications.handleSessionEnd(tx.wired, sessionID),
      );

      await waitForQuiet();
    },

    // Rings, and ends a session in the same commit when the test names one, before any push goes.
    ring: async (ring: Pick<Ring, 'endsAtMs' | 'link'>, endedSessionID?: string) => {
      await running.host.write(running.garden, async (tx) => {
        await running.notifications.ring(tx.wired, {
          ...ring,
          cause: { type: 'garden.call', id: 'call-1' },
        });

        if (endedSessionID !== undefined) {
          world.endedSessions.add(endedSessionID);

          await running.notifications.handleSessionEnd(tx.wired, endedSessionID);
        }
      });

      await waitForQuiet();
    },
    countRingable: () =>
      running.host.read(running.garden, (tx) => running.notifications.countRingable(tx.wired)),
    readQuietEndMs: () =>
      running.host.read(running.garden, (tx) => running.notifications.readQuietEndMs(tx.wired)),
    readOpenedLog: () => running.host.readOpenedLog(),
    readActionPayloads: (actionID: string) => running.host.readActionPayloads(actionID),
    readPushes: () =>
      running.host.read(running.notifications.feature, (tx) =>
        tx.db.selectFrom('notifications_pushes').select('state').orderBy('notice_seq').execute(),
      ),

    // Whether the store says that an alert is held.
    readIsAlertHeld: async () => {
      const notice = await running.host.read(running.notifications.feature, (tx) =>
        tx.db
          .selectFrom('notifications_notices')
          .select('is_alert_held')
          .orderBy('seq', 'desc')
          .limit(1)
          .executeTakeFirst(),
      );

      return notice?.is_alert_held === 1;
    },
  };
}

function buildGarden() {
  const kit = defineFeature<object>()({
    name: 'garden',
    subjects: {
      bed: { shortIDPrefix: 'bed', forget: 'plain' },
      session: { shortIDPrefix: 'gse', forget: 'plain' },
      call: { shortIDPrefix: 'gca', forget: 'plain' },
    },
    migrations: [],
  });

  return kit.feature({
    operations: {},
    projections: [
      kit.projection({
        name: 'beds',
        version: 1,
        kinds: ['garden.bed-changed'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      }),
    ],
  });
}
