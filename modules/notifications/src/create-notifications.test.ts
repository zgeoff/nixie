import { expect, test } from 'bun:test';
import { defineFeature } from '@heynixie/kernel';
import type { PassNetwork, SubjectRef } from '@heynixie/kernel';
import { createTestPassNetwork, waitForQuiet } from '@heynixie/kernel/test-utils';
import { startTestDistribution } from '@heynixie/test-distribution';
import invariant from 'tiny-invariant';
import { createNotifications } from './create-notifications.ts';
import { HOUR_MS, NIXIE_ORIGIN, OTHER_PUSH_ORIGIN, PUSH_ORIGIN } from './test-utils/constants.ts';
import { createTestBrowser } from './test-utils/create-test-browser.ts';
import { readDeliveryState } from './test-utils/read-delivery-state.ts';
import type { CallPorts, Ring, WaitingItem } from './types.ts';

interface NotificationsOptions {
  readonly startMs?: number;
  readonly batchSeconds?: number;
  readonly presenceSeconds?: number;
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

  // Left out, the bed's ID.
  readonly text?: string;
}

type TestBrowser = ReturnType<typeof createTestBrowser>;

// The feature on the real kernel with its worker running, a garden whose beds and paths wait, and a push
// service that records what reaches it.
async function setupTest(options: NotificationsOptions = {}) {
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

  const createParts = () => {
    const kit = defineFeature<object>()({
      name: 'garden',
      subjects: {
        bed: { shortIDPrefix: 'bed', forget: 'plain' },
        session: { shortIDPrefix: 'gse', forget: 'plain' },
        call: { shortIDPrefix: 'gca', forget: 'plain' },
      },
      migrations: [],
    });

    const garden = kit.feature({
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

    return {
      garden,
      notifications: createNotifications({
        sources: [buildSource('beds'), buildSource('paths')],
        origin: NIXIE_ORIGIN,
        readZone: () => Promise.resolve('UTC'),
        batchSeconds: options.batchSeconds ?? 30,
        presenceSeconds: options.presenceSeconds ?? 120,
        pickSessionID: (cause) => cause.find((one) => one.type === 'garden.session')?.id ?? null,
        readLink: () => Promise.resolve('/beds'),
        isSessionLive: (_wired, sessionID) => Promise.resolve(!world.endedSessions.has(sessionID)),
        readLastShownAtMs: () => {
          world.onShownRead();

          return world.shownAtMs;
        },
        calls,
      }),
    };
  };

  const current: { value: ReturnType<typeof createParts> | null } = { value: null };

  const answerRequest: PassNetwork['fetch'] = async (pass, url, init) => {
    const reply = await passNetwork.network.fetch(pass, url, init);

    posted.push({
      url,
      body: init?.body instanceof Uint8Array ? init.body : new Uint8Array(),
      headers: new Headers(init?.headers),
    });

    await world.beforeAnswer();

    return reply;
  };

  const ctx = await startTestDistribution(
    () => {
      const parts = createParts();

      current.value = parts;

      return { features: [parts.notifications.feature, parts.garden] as const };
    },
    {
      startsAt: options.startMs ?? '2031-03-05T12:00:00Z',
      network: {
        fetch: answerRequest,
        connect: passNetwork.network.connect,
      },
      log: (event, fields) => {
        lines.push(JSON.stringify([event, fields]));
      },
    },
  );

  const readParts = () => {
    invariant(current.value, 'notifications started');

    return current.value;
  };

  const touchBeds = async () => {
    await ctx.kernel.write(readParts().garden, (tx) =>
      tx.append({ kind: 'garden.bed-changed', subject: tx.newSubject('garden.bed') }),
    );

    await waitForQuiet();
  };

  const actAs = async (sessionID: string | null, operation: string, input: object) => {
    const cause = sessionID === null ? [] : [{ type: 'garden.session', id: sessionID }];

    const result = await ctx.kernel.capability(undefined, { cause }).actByName(operation, input);

    await waitForQuiet();

    return result;
  };

  const readDelivery = () =>
    ctx.kernel.read(readParts().notifications.feature, (tx) => readDeliveryState(tx.db));

  return {
    world,
    lines,
    posted,

    // How the push service answers each request, 201 by default.
    answers: passNetwork.answers,
    crash: ctx.crash,
    restart: ctx.restart,
    hold: ctx.hold,
    readOpenCards: ctx.readOpenCards,

    // Passes the second in which a round decides on a notice, and stops nixie before its pushes go. A
    // round asks once to look, and once more in the write that decides.
    stopWhenDecided: async () => {
      const stopping: Promise<unknown>[] = [];
      const asked = { count: 0 };

      world.onShownRead = () => {
        asked.count += 1;

        if (asked.count === 2) {
          stopping.push(ctx.kernel.host.stop({ graceMs: 0 }));
        }
      };

      await ctx.advanceTo(ctx.kernel.clock.now() + 1000);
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
        sinceMs: bed.sinceMs ?? ctx.kernel.clock.now(),
        level: bed.level ?? 'alert',
        text: bed.text ?? bed.id,
      });

      await touchBeds();
    },
    removeBed: async (id: string) => {
      world.beds = world.beds.filter((bed) => bed.subject.id !== id);

      await touchBeds();
    },
    touchBeds,

    // Says that what waits changed, as a source that wakes on no subject type has to.
    noteWaitingChanged: async () => {
      await ctx.kernel.write(readParts().garden, (tx) =>
        readParts().notifications.noteWaitingChanged(tx.wired),
      );

      await waitForQuiet();
    },

    // Moves the clock a second at a time, so each worker wakes at its own time.
    pass: async (seconds: number) => {
      for (let second = 0; second < seconds; second += 1) {
        await ctx.advanceTo(ctx.kernel.clock.now() + 1000);
      }
    },

    // Moves the clock in one step, for a long stretch in which nothing is due.
    skip: async (durationMs: number) => {
      await ctx.advanceTo(ctx.kernel.clock.now() + durationMs);
    },
    now: () => ctx.kernel.clock.now(),
    listReceived: (browser: TestBrowser) =>
      posted
        .filter((one) => one.url === browser.registration.endpoint)
        .map((one) => browser.readPush(one.body)),
    endSession: async (sessionID: string) => {
      world.endedSessions.add(sessionID);

      await ctx.kernel.write(readParts().garden, (tx) =>
        readParts().notifications.handleSessionEnd(tx.wired, sessionID),
      );

      await waitForQuiet();
    },

    // Rings, and ends a session in the same commit when the test names one, before any push goes.
    ring: async (ring: Pick<Ring, 'endsAtMs' | 'link'>, endedSessionID?: string) => {
      await ctx.kernel.write(readParts().garden, async (tx) => {
        await readParts().notifications.ring(tx.wired, {
          ...ring,
          cause: { type: 'garden.call', id: 'call-1' },
        });

        if (endedSessionID !== undefined) {
          world.endedSessions.add(endedSessionID);

          await readParts().notifications.handleSessionEnd(tx.wired, endedSessionID);
        }
      });

      await waitForQuiet();
    },
    countRingable: () =>
      ctx.kernel.read(readParts().garden, (tx) =>
        readParts().notifications.countRingable(tx.wired),
      ),
    readQuietEndMs: () =>
      ctx.kernel.read(readParts().garden, (tx) =>
        readParts().notifications.readQuietEndMs(tx.wired),
      ),
    readOpenedLog: () => ctx.kernel.readOpenedLog(),
    readActionPayloads: (actionID: string) => ctx.kernel.readActionPayloads(actionID),
    readPushes: async () => {
      const delivery = await readDelivery();

      return delivery.pushes;
    },
    readIsAlertHeld: async () => {
      const delivery = await readDelivery();

      return delivery.isAlertHeld;
    },
  };
}

test('it sends one alert for what came within the wait for more', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();
  const desk = ctx.createBrowser();

  await ctx.turnOn('phone', phone);
  await ctx.turnOn('desk', desk);
  await ctx.addBed({ id: 'roses' });
  await ctx.pass(20);
  await ctx.addBed({ id: 'beans' });

  const early = ctx.listReceived(phone);

  await ctx.pass(10);

  const alert = {
    text: 'roses\nbeans',
    link: `${NIXIE_ORIGIN}/approvals`,
    isLoud: true,
  };

  expect([early, ctx.listReceived(phone), ctx.listReceived(desk)]).toStrictEqual([
    [],
    [alert],
    [alert],
  ]);
});

test('it gives a line to what waits in every source', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);

  ctx.world.paths.push({
    subject: { type: 'garden.bed', id: 'gravel' },
    sinceMs: ctx.now(),
    level: 'silent',
    text: 'gravel',
  });

  await ctx.addBed({ id: 'roses' });
  await ctx.pass(30);

  expect(ctx.listReceived(phone)).toStrictEqual([
    { text: 'roses\ngravel', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true },
  ]);
});

test('it reads the sources again when told that what waits changed', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);

  ctx.world.paths.push({
    subject: { type: 'garden.bed', id: 'gravel' },
    sinceMs: ctx.now(),
    level: 'alert',
    text: 'gravel',
  });

  await ctx.noteWaitingChanged();
  await ctx.pass(30);

  expect(ctx.listReceived(phone)).toStrictEqual([
    { text: 'gravel', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true },
  ]);
});

test('it takes both waits from its options', async () => {
  const ctx = await setupTest({ batchSeconds: 1, presenceSeconds: 5 });

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);

  ctx.world.shownAtMs = ctx.now();

  await ctx.addBed({ id: 'roses' });
  await ctx.pass(4);

  const early = ctx.listReceived(phone).length;

  await ctx.pass(1);

  ctx.world.shownAtMs = null;

  await ctx.addBed({ id: 'beans' });
  await ctx.pass(1);

  expect([early, ctx.listReceived(phone).length]).toStrictEqual([0, 2]);
});

test('it holds an alert while a page is on screen, and sends it 2 minutes after the page goes', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);

  ctx.world.shownAtMs = ctx.now();

  await ctx.addBed({ id: 'roses' });
  await ctx.pass(60);

  ctx.world.shownAtMs = ctx.now();

  await ctx.pass(119);

  const early = ctx.listReceived(phone).length;

  await ctx.pass(1);

  expect([early, ctx.listReceived(phone).length]).toStrictEqual([0, 1]);
});

test('it silently replaces the notice when an item goes, and says so when none is left', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);
  await ctx.addBed({ id: 'roses' });
  await ctx.addBed({ id: 'beans' });
  await ctx.pass(30);
  await ctx.removeBed('roses');
  await ctx.pass(30);
  await ctx.removeBed('beans');
  await ctx.pass(30);

  expect(ctx.listReceived(phone)).toStrictEqual([
    { text: 'roses\nbeans', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true },
    { text: 'beans', link: `${NIXIE_ORIGIN}/approvals`, isLoud: false },
    { text: 'Nothing waits for you now.', link: `${NIXIE_ORIGIN}/approvals`, isLoud: false },
  ]);
});

test('it silently sends the replacement text once when the number of waiting items stays the same', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);
  await ctx.addBed({ id: 'moss', level: 'silent', text: 'Water the moss' });
  await ctx.pass(30);
  await ctx.removeBed('moss');
  await ctx.addBed({ id: 'fern', level: 'silent', text: 'Move the fern' });
  await ctx.pass(30);
  await ctx.skip(2 * HOUR_MS);

  expect(ctx.listReceived(phone)).toStrictEqual([
    { text: 'Water the moss', link: `${NIXIE_ORIGIN}/approvals`, isLoud: false },
    { text: 'Move the fern', link: `${NIXIE_ORIGIN}/approvals`, isLoud: false },
  ]);
});

test('it tells every browser that nothing waits once any got a notice, and none before', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();
  const desk = ctx.createBrowser();

  await ctx.turnOn('phone', phone);
  await ctx.addBed({ id: 'moss' });
  await ctx.removeBed('moss');
  await ctx.pass(60);

  const before = ctx.listReceived(phone).length;

  await ctx.addBed({ id: 'roses' });
  await ctx.pass(30);
  await ctx.turnOn('desk', desk);
  await ctx.removeBed('roses');
  await ctx.pass(60);

  const none = {
    text: 'Nothing waits for you now.',
    link: `${NIXIE_ORIGIN}/approvals`,
    isLoud: false,
  };

  expect([before, ctx.listReceived(phone).at(-1), ctx.listReceived(desk)]).toStrictEqual([
    0,
    none,
    [none],
  ]);
});

test('it never buzzes for what waited before the first browser was on', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();

  await ctx.addBed({ id: 'roses' });
  await ctx.turnOn('phone', phone);
  await ctx.pass(60);

  const before = ctx.listReceived(phone).length;

  await ctx.addBed({ id: 'beans' });
  await ctx.pass(30);

  expect([before, ctx.listReceived(phone)]).toStrictEqual([
    0,
    [{ text: 'roses\nbeans', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true }],
  ]);
});

test('it alerts for an item found late, though it is older than the last notice', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);
  await ctx.addBed({ id: 'roses' });
  await ctx.pass(30);
  await ctx.addBed({ id: 'late-backup', sinceMs: ctx.now() - 24 * HOUR_MS });
  await ctx.pass(30);

  expect(ctx.listReceived(phone)).toStrictEqual([
    { text: 'roses', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true },
    { text: 'roses\nlate-backup', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true },
  ]);
});

test('it looks again at the time a source names, with no event', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);

  ctx.world.nextAtMs = ctx.now() + 40_000;

  await ctx.touchBeds();

  ctx.world.beds.push({
    subject: { type: 'garden.bed', id: 'returned' },
    sinceMs: ctx.now() + 40_000,
    level: 'alert',
    text: 'returned',
  });

  await ctx.pass(69);

  const early = ctx.listReceived(phone).length;

  await ctx.pass(1);

  expect([early, ctx.listReceived(phone).length]).toStrictEqual([0, 1]);
});

test('it holds an alert through quiet hours, and still sends it after a restart in between', async () => {
  const ctx = await setupTest({ startMs: Date.parse('2031-03-05T22:30:00Z') });

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);

  await ctx.actAs('phone', 'notifications.change-settings', {
    quietHours: { from: '22:00', until: '07:00' },
  });

  await ctx.addBed({ id: 'roses' });
  await ctx.pass(60);
  await ctx.restart();
  await ctx.skip(8 * HOUR_MS);

  const during = ctx.listReceived(phone).length;

  await ctx.skip(HOUR_MS / 2);
  await ctx.pass(30);

  expect([during, ctx.listReceived(phone)]).toStrictEqual([
    0,
    [{ text: 'roses', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true }],
  ]);
});

test('it alerts when quiet hours end for a card that came back in them with no event', async () => {
  const ctx = await setupTest({ startMs: Date.parse('2031-03-05T22:30:00Z') });

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);

  await ctx.actAs('phone', 'notifications.change-settings', {
    quietHours: { from: '22:00', until: '07:00' },
  });

  const backAtMs = ctx.now() + HOUR_MS;

  ctx.world.nextAtMs = backAtMs;

  await ctx.touchBeds();

  ctx.world.nextAtMs = null;

  ctx.world.beds.push({
    subject: { type: 'garden.bed', id: 'returned' },
    sinceMs: backAtMs,
    level: 'alert',
    text: 'returned',
  });

  await ctx.skip(HOUR_MS);
  await ctx.pass(60);

  const during = ctx.listReceived(phone);

  await ctx.skip(8 * HOUR_MS);
  await ctx.pass(30);

  expect([during, ctx.listReceived(phone)]).toStrictEqual([
    [],
    [{ text: 'returned', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true }],
  ]);
});

test('it sends nothing at the end of quiet hours for a card that was answered in them', async () => {
  const ctx = await setupTest({ startMs: Date.parse('2031-03-05T22:30:00Z') });

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);

  await ctx.actAs('phone', 'notifications.change-settings', {
    quietHours: { from: '22:00', until: '07:00' },
  });

  await ctx.addBed({ id: 'roses' });
  await ctx.pass(60);
  await ctx.removeBed('roses');
  await ctx.skip(9 * HOUR_MS);
  await ctx.pass(60);

  expect(ctx.listReceived(phone)).toStrictEqual([]);
});

test('it alerts when quiet hours end if anything still waits, though the card was answered and nixie restarted', async () => {
  const ctx = await setupTest({ startMs: Date.parse('2031-03-05T22:30:00Z') });

  const phone = ctx.createBrowser();

  await ctx.addBed({ id: 'moss', level: 'silent' });
  await ctx.turnOn('phone', phone);

  await ctx.actAs('phone', 'notifications.change-settings', {
    quietHours: { from: '22:00', until: '07:00' },
  });

  await ctx.addBed({ id: 'roses' });
  await ctx.pass(60);

  const isHeld = await ctx.readIsAlertHeld();

  await ctx.removeBed('roses');
  await ctx.restart();
  await ctx.skip(9 * HOUR_MS);
  await ctx.pass(60);

  expect([isHeld, ctx.listReceived(phone), await ctx.readIsAlertHeld()]).toStrictEqual([
    true,
    [{ text: 'moss', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true }],
    false,
  ]);
});

test('it drops a held alert once nothing waits, so a silent item afterwards makes no sound', async () => {
  const ctx = await setupTest({ startMs: Date.parse('2031-03-05T22:30:00Z') });

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);

  await ctx.actAs('phone', 'notifications.change-settings', {
    quietHours: { from: '22:00', until: '07:00' },
  });

  await ctx.addBed({ id: 'roses' });
  await ctx.pass(60);
  await ctx.removeBed('roses');
  await ctx.addBed({ id: 'moss', level: 'silent' });
  await ctx.pass(60);

  expect([ctx.listReceived(phone), await ctx.readIsAlertHeld()]).toStrictEqual([
    [{ text: 'moss', link: `${NIXIE_ORIGIN}/approvals`, isLoud: false }],
    false,
  ]);
});

test('it says at once that nothing waits when a held alert drops and a notice had gone', async () => {
  const ctx = await setupTest({ startMs: Date.parse('2031-03-05T21:58:00Z') });

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);

  await ctx.actAs('phone', 'notifications.change-settings', {
    quietHours: { from: '22:00', until: '07:00' },
  });

  await ctx.addBed({ id: 'roses' });
  await ctx.pass(150);
  await ctx.addBed({ id: 'beans' });
  await ctx.removeBed('roses');
  await ctx.removeBed('beans');
  await ctx.pass(60);

  const link = `${NIXIE_ORIGIN}/approvals`;

  expect(ctx.listReceived(phone)).toStrictEqual([
    { text: 'roses', link, isLoud: true },
    { text: 'Nothing waits for you now.', link, isLoud: false },
  ]);
});

test('it holds an alert that went late for quiet hours once its urgent item was answered', async () => {
  const ctx = await setupTest({ startMs: Date.parse('2031-03-05T23:00:00Z') });

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);

  await ctx.actAs('phone', 'notifications.change-settings', {
    quietHours: { from: '22:00', until: '07:00' },
  });

  ctx.answers.set(PUSH_ORIGIN, () => new Response(null, { status: 429 }));

  await ctx.addBed({ id: 'frost', level: 'urgent' });
  await ctx.addBed({ id: 'roses' });
  await ctx.pass(30);
  await ctx.removeBed('frost');

  ctx.answers.delete(PUSH_ORIGIN);

  await ctx.pass(120);

  const during = ctx.posted.length;

  await ctx.skip(8 * HOUR_MS);
  await ctx.pass(60);

  expect([during, ctx.listReceived(phone).at(-1)]).toStrictEqual([
    1,
    { text: 'roses', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true },
  ]);
});

test('it sends an urgent item through quiet hours, and once only', async () => {
  const ctx = await setupTest({ startMs: Date.parse('2031-03-05T22:30:00Z') });

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);

  await ctx.actAs('phone', 'notifications.change-settings', {
    quietHours: { from: '22:00', until: '07:00' },
  });

  await ctx.addBed({ id: 'the plan is used up', level: 'urgent' });
  await ctx.pass(30);

  const during = ctx.listReceived(phone);

  await ctx.skip(9 * HOUR_MS);
  await ctx.pass(60);

  expect([during, ctx.listReceived(phone).length]).toStrictEqual([
    [{ text: 'the plan is used up', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true }],
    1,
  ]);
});

test('it sends an urgent item that comes while another alert is held, and nothing more at the end', async () => {
  const ctx = await setupTest({ startMs: Date.parse('2031-03-05T22:30:00Z') });

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);

  await ctx.actAs('phone', 'notifications.change-settings', {
    quietHours: { from: '22:00', until: '07:00' },
  });

  await ctx.addBed({ id: 'roses' });
  await ctx.pass(60);
  await ctx.addBed({ id: 'the shed is on fire', level: 'urgent' });
  await ctx.pass(1);

  const during = ctx.listReceived(phone);

  await ctx.skip(9 * HOUR_MS);
  await ctx.pass(60);

  expect([during, ctx.listReceived(phone).length]).toStrictEqual([
    [
      {
        text: 'roses\nthe shed is on fire',
        link: `${NIXIE_ORIGIN}/approvals`,
        isLoud: true,
      },
    ],
    1,
  ]);
});

test('it sends nothing while a call is live, and sends the notice once the call ends', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);

  ctx.world.isCallLive = true;

  await ctx.addBed({ id: 'roses', level: 'urgent' });
  await ctx.pass(90);

  const during = ctx.listReceived(phone).length;

  ctx.world.isCallLive = false;

  await ctx.pass(30);

  expect([during, ctx.listReceived(phone).length]).toStrictEqual([0, 1]);
});

test('it holds a first silent notice while a page is on screen, and replaces a told one at once', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);

  ctx.world.shownAtMs = ctx.now();

  await ctx.addBed({ id: 'moss', level: 'silent' });
  await ctx.pass(119);

  const during = ctx.listReceived(phone).length;

  await ctx.pass(1);

  ctx.world.shownAtMs = ctx.now();

  await ctx.addBed({ id: 'fern', level: 'silent' });
  await ctx.pass(30);

  expect([during, ctx.listReceived(phone)]).toStrictEqual([
    0,
    [
      { text: 'moss', link: `${NIXIE_ORIGIN}/approvals`, isLoud: false },
      { text: 'moss\nfern', link: `${NIXIE_ORIGIN}/approvals`, isLoud: false },
    ],
  ]);
});

test('it reads quiet hours without a browser and reports that notifications are off there', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);

  await ctx.actAs('phone', 'notifications.change-settings', {
    quietHours: { from: '21:30', until: '06:00' },
  });

  const read = await ctx.read(null);

  expect(read).toStrictEqual({
    publicKey: expect.any(String),
    isOn: false,
    quietHours: { from: '21:30', until: '06:00' },
  });
});

test('it forgets a browser that the push service says is gone', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);

  ctx.answers.set(PUSH_ORIGIN, () => new Response(null, { status: 410 }));

  await ctx.addBed({ id: 'roses' });
  await ctx.pass(30);

  const read = await ctx.read('phone');

  expect([ctx.posted.length, read]).toStrictEqual([
    1,
    {
      publicKey: expect.any(String),
      isOn: false,
      quietHours: null,
    },
  ]);
});

test('it keeps a browser that registered again while the push service answered that it is gone', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);

  const answering = Promise.withResolvers<void>();
  const asked = Promise.withResolvers<undefined>();

  ctx.answers.set(PUSH_ORIGIN, () => {
    asked.resolve(undefined);

    return new Response(null, { status: 410 });
  });

  ctx.world.beforeAnswer = () => answering.promise;

  await ctx.addBed({ id: 'roses' });
  await ctx.pass(30);

  await asked.promise;

  await ctx.turnOn('phone', phone);

  answering.resolve();

  await ctx.pass(1);

  const read = await ctx.read('phone');

  expect(read).toStrictEqual({
    publicKey: expect.any(String),
    isOn: true,
    quietHours: null,
  });
});

test('it tries again after the wait that a busy push service names, and reads what waits again', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);

  ctx.answers.set(
    PUSH_ORIGIN,
    () => new Response(null, { status: 429, headers: { 'retry-after': '60' } }),
  );

  await ctx.addBed({ id: 'roses' });
  await ctx.addBed({ id: 'beans' });
  await ctx.pass(30);

  ctx.answers.delete(PUSH_ORIGIN);
  ctx.world.beds.pop();

  await ctx.pass(60);

  expect(ctx.listReceived(phone)).toStrictEqual([
    { text: 'roses\nbeans', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true },
    { text: 'roses', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true },
  ]);
});

test('it never repeats a push that may have arrived when a page holds the push of another browser', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();
  const desk = ctx.createBrowser(OTHER_PUSH_ORIGIN);

  await ctx.turnOn('phone', phone);
  await ctx.turnOn('desk', desk);

  ctx.answers.set(PUSH_ORIGIN, () => new Response(null, { status: 500 }));
  ctx.answers.set(OTHER_PUSH_ORIGIN, () => new Response(null, { status: 429 }));

  await ctx.addBed({ id: 'roses' });
  await ctx.pass(30);

  ctx.answers.clear();

  ctx.world.shownAtMs = ctx.now();

  await ctx.pass(240);

  expect(ctx.listReceived(phone).length).toBe(1);
});

test('it says nothing of an empty notice to a browser that was told nothing, when its first push went late', async () => {
  const ctx = await setupTest();

  await ctx.turnOn('phone', ctx.createBrowser());

  ctx.answers.set(PUSH_ORIGIN, () => new Response(null, { status: 429 }));

  await ctx.addBed({ id: 'moss', level: 'silent' });
  await ctx.pass(30);
  await ctx.removeBed('moss');

  ctx.answers.delete(PUSH_ORIGIN);

  await ctx.pass(120);

  expect(ctx.posted.length).toBe(1);
});

test('it still alerts for a card once a source that failed during a late push answers again', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);

  ctx.answers.set(PUSH_ORIGIN, () => new Response(null, { status: 429 }));

  await ctx.addBed({ id: 'roses' });
  await ctx.pass(30);

  ctx.answers.delete(PUSH_ORIGIN);

  ctx.world.isSourceBroken = true;

  await ctx.pass(60);

  const during = ctx.posted.length;

  ctx.world.isSourceBroken = false;

  await ctx.touchBeds();
  await ctx.pass(60);

  expect([during, ctx.listReceived(phone).at(-1)]).toStrictEqual([
    1,
    { text: 'roses', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true },
  ]);
});

test('it still alerts for a card whose alert waits for a busy push service when another card goes', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);
  await ctx.addBed({ id: 'roses' });
  await ctx.pass(30);

  ctx.answers.set(
    PUSH_ORIGIN,
    () => new Response(null, { status: 429, headers: { 'retry-after': '120' } }),
  );

  await ctx.addBed({ id: 'beans' });
  await ctx.pass(30);

  ctx.answers.delete(PUSH_ORIGIN);

  const busy = ctx.posted.length;

  await ctx.removeBed('roses');
  await ctx.pass(240);

  expect(ctx.listReceived(phone).slice(busy)).toStrictEqual([
    { text: 'beans', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true },
  ]);
});

test('it clears a late waiting line after a busy push service accepts the alert retry', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();
  const desk = ctx.createBrowser(OTHER_PUSH_ORIGIN);

  await ctx.turnOn('phone', phone);
  await ctx.turnOn('desk', desk);

  ctx.answers.set(
    PUSH_ORIGIN,
    () => new Response(null, { status: 429, headers: { 'retry-after': '60' } }),
  );

  ctx.answers.set(
    OTHER_PUSH_ORIGIN,
    () => new Response(null, { status: 429, headers: { 'retry-after': '65' } }),
  );

  await ctx.addBed({ id: 'roses' });
  await ctx.pass(30);

  ctx.answers.clear();

  ctx.world.beds.push({
    subject: { type: 'garden.bed', id: 'fern' },
    sinceMs: ctx.now(),
    level: 'silent',
    text: 'fern',
  });

  await ctx.pass(61);

  const retry = ctx.listReceived(phone).at(-1);

  await ctx.removeBed('fern');
  await ctx.pass(5);

  const deskRetry = ctx.listReceived(desk).at(-1);

  await ctx.pass(120);

  expect({ retry, deskRetry, phone: ctx.listReceived(phone).slice(2) }).toStrictEqual({
    retry: { text: 'roses\nfern', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true },
    deskRetry: { text: 'roses', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true },
    phone: [{ text: 'roses', link: `${NIXIE_ORIGIN}/approvals`, isLoud: false }],
  });
});

test('it sends a same-count silent replacement once when an alert retries after a busy push service', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);
  await ctx.addBed({ id: 'roses' });
  await ctx.pass(30);

  ctx.answers.set(
    PUSH_ORIGIN,
    () => new Response(null, { status: 429, headers: { 'retry-after': '60' } }),
  );

  await ctx.addBed({ id: 'beans' });
  await ctx.pass(30);

  const waiting: WaitingItem = {
    subject: { type: 'garden.bed', id: 'fern' },
    sinceMs: ctx.now(),
    level: 'silent',
    text: 'Move the fern',
  };

  ctx.world.beds = [waiting];

  await ctx.touchBeds();

  ctx.answers.delete(PUSH_ORIGIN);

  await ctx.pass(59);

  const beforeRetry = ctx.posted.length;

  await ctx.pass(61);

  const written = JSON.stringify([ctx.lines, await ctx.readOpenedLog()]);

  expect({
    beforeRetry,
    pushes: ctx.listReceived(phone),
    hasTextInLog: written.includes(waiting.text),
  }).toStrictEqual({
    beforeRetry: 2,
    pushes: [
      { text: 'roses', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true },
      { text: 'roses\nbeans', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true },
      { text: 'Move the fern', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true },
    ],
    hasTextInLog: false,
  });
});

test('it silently replaces the notice once when a waiting item says something new', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);
  await ctx.addBed({ id: 'roses', text: 'The roses are dry.' });
  await ctx.pass(30);

  const sinceMs = ctx.world.beds[0]?.sinceMs ?? 0;

  ctx.world.beds = [
    {
      subject: { type: 'garden.bed', id: 'roses' },
      sinceMs,
      rewordedAtMs: ctx.now(),
      level: 'alert',
      text: 'The roses need a gardener.',
    },
  ];

  await ctx.touchBeds();
  await ctx.pass(30);
  await ctx.skip(2 * HOUR_MS);

  expect(ctx.listReceived(phone)).toStrictEqual([
    { text: 'The roses are dry.', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true },
    { text: 'The roses need a gardener.', link: `${NIXIE_ORIGIN}/approvals`, isLoud: false },
  ]);
});

test('it replaces new words for a browser whose late alert brought the old ones', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);
  await ctx.addBed({ id: 'roses' });
  await ctx.pass(30);

  ctx.answers.set(
    PUSH_ORIGIN,
    () => new Response(null, { status: 429, headers: { 'retry-after': '60' } }),
  );

  await ctx.addBed({ id: 'beans' });
  await ctx.pass(30);

  const fern: WaitingItem = {
    subject: { type: 'garden.bed', id: 'fern' },
    sinceMs: ctx.now(),
    level: 'silent',
    text: 'Move the fern',
  };

  ctx.world.beds = [fern];

  await ctx.touchBeds();

  ctx.answers.delete(PUSH_ORIGIN);

  await ctx.pass(120);

  ctx.world.beds = [{ ...fern, rewordedAtMs: ctx.now(), text: 'Water the fern' }];

  await ctx.touchBeds();
  await ctx.pass(30);

  expect(ctx.listReceived(phone).slice(2)).toStrictEqual([
    { text: 'Move the fern', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true },
    { text: 'Water the fern', link: `${NIXIE_ORIGIN}/approvals`, isLoud: false },
  ]);
});

test('it sends a same-count replacement to the browser whose alert retry is held', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();
  const desk = ctx.createBrowser(OTHER_PUSH_ORIGIN);

  await ctx.turnOn('phone', phone);
  await ctx.turnOn('desk', desk);
  await ctx.addBed({ id: 'roses' });
  await ctx.pass(30);

  ctx.answers.set(
    PUSH_ORIGIN,
    () => new Response(null, { status: 429, headers: { 'retry-after': '60' } }),
  );

  ctx.answers.set(
    OTHER_PUSH_ORIGIN,
    () => new Response(null, { status: 429, headers: { 'retry-after': '120' } }),
  );

  await ctx.addBed({ id: 'beans' });
  await ctx.pass(30);

  const beforeRetry = [ctx.listReceived(phone).at(-1), ctx.listReceived(desk).at(-1)];

  ctx.answers.clear();

  ctx.world.beds = [];

  await ctx.addBed({ id: 'fern', level: 'silent', text: 'Move the fern' });
  await ctx.pass(61);

  const retry = ctx.listReceived(phone).at(-1);

  ctx.world.shownAtMs = ctx.now();

  await ctx.restart();
  await ctx.pass(150);

  const oldAlert = { text: 'roses\nbeans', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true };
  const retried = { text: 'Move the fern', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true };

  const pushes = await ctx.readPushes();

  expect({
    beforeRetry,
    retry,
    phone: ctx.listReceived(phone).slice(2),
    desk: ctx.listReceived(desk).slice(2),
    replacements: pushes
      .slice(-2)
      .map((push) => push.state)
      .toSorted(),
  }).toStrictEqual({
    beforeRetry: [oldAlert, oldAlert],
    retry: retried,
    phone: [retried],
    desk: [{ ...retried, isLoud: false }],
    replacements: ['nothing', 'sent'],
  });
});

test('it sends a replacement once to the browser that retries after another browser got the alert', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();
  const desk = ctx.createBrowser(OTHER_PUSH_ORIGIN);

  await ctx.turnOn('phone', phone);
  await ctx.turnOn('desk', desk);
  await ctx.addBed({ id: 'roses' });
  await ctx.pass(30);

  ctx.answers.set(
    OTHER_PUSH_ORIGIN,
    () => new Response(null, { status: 429, headers: { 'retry-after': '60' } }),
  );

  await ctx.addBed({ id: 'beans' });
  await ctx.pass(30);
  await ctx.pass(59);

  const beforeRetry = await ctx.readPushes();

  ctx.answers.clear();

  ctx.world.beds = [];

  await ctx.addBed({ id: 'fern', level: 'silent', text: 'Move the fern' });
  await ctx.pass(61);

  const replacement = { text: 'Move the fern', link: `${NIXIE_ORIGIN}/approvals` };

  expect({
    statesBeforeRetry: beforeRetry
      .slice(2)
      .map((push) => push.state)
      .toSorted(),
    phone: ctx.listReceived(phone).slice(2),
    desk: ctx.listReceived(desk).slice(2),
  }).toStrictEqual({
    statesBeforeRetry: ['asked', 'sent'],
    phone: [{ ...replacement, isLoud: false }],
    desk: [{ ...replacement, isLoud: true }],
  });
});

test('it sends a push at the next start when nixie stops between the notice and the push', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);
  await ctx.addBed({ id: 'roses' });
  await ctx.pass(29);
  await ctx.stopWhenDecided();

  const posted = ctx.posted.length;

  await ctx.restart();
  await ctx.pass(60);

  const pushes = await ctx.readPushes();

  expect([posted, ctx.posted.length, pushes]).toStrictEqual([0, 1, [{ state: 'sent' }]]);
});

test('it sends no second try while a page is on screen, and tells the browser afterwards', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);

  ctx.answers.set(PUSH_ORIGIN, () => new Response(null, { status: 429 }));

  await ctx.addBed({ id: 'roses' });
  await ctx.pass(30);

  ctx.answers.delete(PUSH_ORIGIN);

  ctx.world.shownAtMs = ctx.now();

  await ctx.pass(90);

  const during = ctx.posted.length;

  await ctx.pass(90);

  expect([during, ctx.posted.length]).toStrictEqual([1, 2]);
});

test('it sends no second try while a call is live, and tells the browser afterwards', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);

  ctx.answers.set(PUSH_ORIGIN, () => new Response(null, { status: 429 }));

  await ctx.addBed({ id: 'roses' });
  await ctx.pass(30);

  ctx.answers.delete(PUSH_ORIGIN);

  ctx.world.isCallLive = true;

  await ctx.pass(90);

  const during = ctx.posted.length;

  ctx.world.isCallLive = false;

  await ctx.pass(90);

  expect([during, ctx.posted.length]).toStrictEqual([1, 2]);
});

test('it brings new words after a call that held them back', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);
  await ctx.addBed({ id: 'roses', text: 'The roses are dry.' });
  await ctx.pass(30);

  const sinceMs = ctx.world.beds[0]?.sinceMs ?? 0;

  ctx.answers.set(
    PUSH_ORIGIN,
    () => new Response(null, { status: 429, headers: { 'retry-after': '60' } }),
  );

  ctx.world.beds = [
    {
      subject: { type: 'garden.bed', id: 'roses' },
      sinceMs,
      rewordedAtMs: ctx.now(),
      level: 'alert',
      text: 'The roses need a gardener.',
    },
  ];

  await ctx.touchBeds();
  await ctx.pass(30);

  ctx.answers.delete(PUSH_ORIGIN);

  ctx.world.isCallLive = true;

  await ctx.pass(90);

  ctx.world.isCallLive = false;

  await ctx.pass(90);

  expect(ctx.listReceived(phone).at(-1)).toStrictEqual({
    text: 'The roses need a gardener.',
    link: `${NIXIE_ORIGIN}/approvals`,
    isLoud: false,
  });
});

test('it never repeats a push that the push service refuses for good', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);
  await ctx.addBed({ id: 'roses' });
  await ctx.addBed({ id: 'beans' });
  await ctx.pass(30);

  ctx.answers.set(PUSH_ORIGIN, () => new Response(null, { status: 403 }));

  await ctx.removeBed('beans');
  await ctx.pass(200);

  expect(ctx.posted).toHaveLength(2);
});

test('it sends nothing of a push whose session ended before it went', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);

  ctx.answers.set(PUSH_ORIGIN, () => new Response(null, { status: 429 }));

  await ctx.addBed({ id: 'roses' });
  await ctx.pass(30);
  await ctx.endSession('phone');

  ctx.answers.delete(PUSH_ORIGIN);

  await ctx.pass(120);

  const pushes = await ctx.readPushes();

  expect([ctx.posted.length, pushes]).toStrictEqual([1, [{ state: 'off' }]]);
});

test('it erases only this browser’s push address and keys when you turn notifications off', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();
  const desk = ctx.createBrowser();

  await ctx.turnOn('phone', phone);
  await ctx.turnOn('desk', desk);

  const result = await ctx.actAs('phone', 'notifications.turn-off', {});
  const log = await ctx.readOpenedLog();

  const stored = JSON.stringify(log);

  const phoneState = await ctx.read('phone');

  expect(result).toMatchObject({ kind: 'done' });
  expect(phoneState).toMatchObject({ isOn: false });
  expect(stored).not.toInclude(phone.registration.endpoint);
  expect(stored).not.toInclude(phone.registration.keys.auth);
  expect(stored).toInclude(desk.registration.endpoint);

  await ctx.addBed({ id: 'sage' });
  await ctx.pass(30);

  expect(ctx.posted.map((post) => post.url)).toStrictEqual([desk.registration.endpoint]);
});

test('it refuses to turn off notifications without a live session', async () => {
  const ctx = await setupTest();

  ctx.world.endedSessions.add('phone');

  const ended = await ctx.actAs('phone', 'notifications.turn-off', {});
  const none = await ctx.actAs(null, 'notifications.turn-off', {});

  expect([ended, none]).toMatchObject([
    { kind: 'refused', refusal: { code: 'no-session' } },
    { kind: 'refused', refusal: { code: 'no-session' } },
  ]);
});

test('it forgets the browser of a session that ends, and keeps the others', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();
  const desk = ctx.createBrowser();

  await ctx.turnOn('phone', phone);
  await ctx.turnOn('desk', desk);
  await ctx.endSession('phone');
  await ctx.addBed({ id: 'roses' });
  await ctx.pass(30);

  expect([ctx.listReceived(phone).length, ctx.listReceived(desk).length]).toStrictEqual([0, 1]);
});

test('it erases the endpoint and the keys of a browser whose session ends', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);
  await ctx.addBed({ id: 'roses' });
  await ctx.pass(30);

  const logBefore = await ctx.readOpenedLog();

  await ctx.endSession('phone');

  const logAfter = await ctx.readOpenedLog();

  const before = JSON.stringify(logBefore);
  const after = JSON.stringify(logAfter);

  expect([
    before.includes(phone.registration.endpoint),
    after.includes(phone.registration.endpoint),
    after.includes(phone.registration.keys.auth),
  ]).toStrictEqual([true, false, false]);
});

test('it keeps one browser for a session, and one for an endpoint', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();
  const next = ctx.createBrowser();

  await ctx.turnOn('phone', phone);
  await ctx.turnOn('phone', next);

  const ofSession = await ctx.countRingable();

  await ctx.turnOn('desk', next);

  expect([ofSession, await ctx.countRingable(), await ctx.read('phone')]).toMatchObject([
    1,
    1,
    { isOn: false },
  ]);
});

test('it replaces the notice of a browser that registered again', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);
  await ctx.addBed({ id: 'roses' });
  await ctx.pass(30);
  await ctx.turnOn('phone', phone);
  await ctx.removeBed('roses');
  await ctx.pass(30);

  expect(ctx.listReceived(phone)).toStrictEqual([
    { text: 'roses', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true },
    { text: 'Nothing waits for you now.', link: `${NIXIE_ORIGIN}/approvals`, isLoud: false },
  ]);
});

test('it refuses a session that ended and a caller with no session', async () => {
  const ctx = await setupTest();

  ctx.world.endedSessions.add('phone');

  const ended = await ctx.turnOn('phone', ctx.createBrowser());
  const none = await ctx.actAs(null, 'notifications.turn-on', ctx.createBrowser().registration);

  expect([ended, none]).toMatchObject([
    { kind: 'refused', refusal: { code: 'no-session' } },
    { kind: 'refused', refusal: { code: 'no-session' } },
  ]);
});

test('it goes on with a push that a crash left before it went', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);

  ctx.answers.set(PUSH_ORIGIN, () => new Response(null, { status: 429 }));

  await ctx.addBed({ id: 'roses' });
  await ctx.pass(30);

  ctx.answers.delete(PUSH_ORIGIN);

  await ctx.crash();
  await ctx.pass(60);

  const pushes = await ctx.readPushes();

  expect([ctx.posted.length, pushes]).toStrictEqual([2, [{ state: 'sent' }]]);
});

test('it never sends again a push that was out when nixie crashed, and tells the next change', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);

  ctx.answers.set(PUSH_ORIGIN, 'silent');

  await ctx.addBed({ id: 'roses' });
  await ctx.pass(30);

  ctx.answers.delete(PUSH_ORIGIN);

  await ctx.crash();
  await ctx.pass(60);

  const after = ctx.listReceived(phone);

  await ctx.removeBed('roses');
  await ctx.pass(30);

  expect([after, ctx.listReceived(phone)]).toStrictEqual([
    [],
    [{ text: 'Nothing waits for you now.', link: `${NIXIE_ORIGIN}/approvals`, isLoud: false }],
  ]);
});

test('it sends while nixie is paused', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);
  await ctx.actAs('phone', 'kernel.pause', {});
  await ctx.addBed({ id: 'roses' });
  await ctx.pass(30);

  expect(ctx.listReceived(phone)).toHaveLength(1);
});

test('it asks once when no rule lets a push go, and names the push service alone', async () => {
  const ctx = await setupTest();

  ctx.hold('notifications.push');

  await ctx.turnOn('phone', ctx.createBrowser());
  await ctx.addBed({ id: 'roses' });
  await ctx.pass(120);

  const cards = await ctx.readOpenCards();

  expect({ posted: ctx.posted, cards }).toMatchObject({
    posted: [],
    cards: [
      {
        operation: 'notifications.push',
        description: {
          sentence: 'Send one of your browsers a notification',
          fields: [{ label: 'Contacts', value: PUSH_ORIGIN }],
        },
      },
    ],
  });
});

test('it rings every browser at once, through quiet hours and a page on screen, and tells how many it reached', async () => {
  const ctx = await setupTest({ startMs: Date.parse('2031-03-05T23:00:00Z') });

  const phone = ctx.createBrowser();
  const desk = ctx.createBrowser();

  await ctx.turnOn('phone', phone);
  await ctx.turnOn('desk', desk);

  await ctx.actAs('phone', 'notifications.change-settings', {
    quietHours: { from: '22:00', until: '07:00' },
  });

  ctx.world.shownAtMs = ctx.now();

  await ctx.ring({ link: '/threads/orchard?ring=cq4t7w', endsAtMs: ctx.now() + 25_000 });

  const ring = {
    text: 'nixie is calling',
    link: `${NIXIE_ORIGIN}/threads/orchard?ring=cq4t7w`,
    isLoud: true,
  };

  expect([
    ctx.listReceived(phone),
    ctx.listReceived(desk),
    ctx.posted.map((one) => one.headers.get('ttl')),
    ctx.world.rung,
  ]).toStrictEqual([
    [ring],
    [ring],
    ['25', '25'],
    [{ cause: { type: 'garden.call', id: 'call-1' }, reached: 2 }],
  ]);
});

test.each([
  {
    title: 'in quiet hours',
    startMs: Date.parse('2031-03-05T23:00:00Z'),
    quietHours: { from: '22:00', until: '07:00' },
    isShown: false,
  },
  {
    title: 'while a page is on screen',
    startMs: Date.parse('2031-03-05T12:00:00Z'),
    quietHours: null,
    isShown: true,
  },
])('it rings $title, and sends the notice that it holds there afterwards', async (row) => {
  const ctx = await setupTest({ startMs: row.startMs });

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);
  await ctx.actAs('phone', 'notifications.change-settings', { quietHours: row.quietHours });

  ctx.world.shownAtMs = row.isShown ? ctx.now() : null;

  await ctx.addBed({ id: 'roses' });
  await ctx.pass(40);
  await ctx.ring({ link: '/threads/orchard?ring=cq4t7w', endsAtMs: ctx.now() + 25_000 });

  const held = ctx.listReceived(phone);

  await ctx.skip(8 * HOUR_MS);
  await ctx.pass(40);

  const ring = {
    text: 'nixie is calling',
    link: `${NIXIE_ORIGIN}/threads/orchard?ring=cq4t7w`,
    isLoud: true,
  };

  expect([held, ctx.listReceived(phone)]).toStrictEqual([
    [ring],
    [ring, { text: 'roses', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true }],
  ]);
});

test('it completes a ring whose browser the push service refuses, with one try', async () => {
  const ctx = await setupTest();

  await ctx.turnOn('phone', ctx.createBrowser());

  ctx.answers.set(PUSH_ORIGIN, () => new Response(null, { status: 503 }));

  await ctx.ring({ link: '/threads/orchard?ring=cq4t7w', endsAtMs: ctx.now() + 25_000 });
  await ctx.pass(40);

  expect([ctx.posted.length, ctx.world.rung]).toMatchObject([1, [{ reached: 0 }]]);
});

test('it sends nothing for a ring that ended, and completes it', async () => {
  const ctx = await setupTest();

  await ctx.turnOn('phone', ctx.createBrowser());

  ctx.world.isRinging = false;

  await ctx.ring({ link: '/threads/orchard?ring=cq4t7w', endsAtMs: ctx.now() + 25_000 });

  expect([ctx.posted, ctx.world.rung]).toMatchObject([[], [{ reached: 0 }]]);
});

test('it completes a ring whose browser signs out before its push goes', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();
  const desk = ctx.createBrowser();

  await ctx.turnOn('phone', phone);
  await ctx.turnOn('desk', desk);
  await ctx.ring({ link: '/threads/orchard?ring=cq4t7w', endsAtMs: ctx.now() + 25_000 }, 'desk');

  expect([
    ctx.listReceived(phone).length,
    ctx.listReceived(desk).length,
    ctx.world.rung,
  ]).toMatchObject([1, 0, [{ reached: 1 }]]);
});

test('it reaches nobody with a ring when no browser is on', async () => {
  const ctx = await setupTest();

  await ctx.ring({ link: '/threads/orchard?ring=cq4t7w', endsAtMs: ctx.now() + 25_000 });

  expect(ctx.world.rung).toMatchObject([{ reached: 0 }]);
});

test('it reads what the page shows', async () => {
  const ctx = await setupTest();

  await ctx.turnOn('phone', ctx.createBrowser());

  const read = await ctx.read('phone');

  expect(read).toStrictEqual({
    publicKey: expect.stringMatching(/^[\w-]{87}$/u),
    isOn: true,
    quietHours: null,
  });
});

test.each([
  {
    title: 'quiet hours that end when they start',
    change: { quietHours: { from: '07:00', until: '07:00' } },
  },
  { title: 'a time that is none', change: { quietHours: { from: '24:00', until: '07:00' } } },
  { title: 'a wait', change: { quietHours: null, batchSeconds: 45 } },
])('it refuses $title', async (row) => {
  const ctx = await setupTest();
  const changed = await ctx.actAs('phone', 'notifications.change-settings', row.change);

  expect(changed).toMatchObject({ kind: 'invalid' });
});

test('it clears quiet hours, and tells the calls when they end', async () => {
  const ctx = await setupTest({ startMs: Date.parse('2031-03-05T22:30:00Z') });

  await ctx.actAs('phone', 'notifications.change-settings', {
    quietHours: { from: '22:00', until: '07:00' },
  });

  const during = await ctx.readQuietEndMs();

  await ctx.actAs('phone', 'notifications.change-settings', { quietHours: null });

  expect([during, await ctx.readQuietEndMs()]).toStrictEqual([
    Date.parse('2031-03-06T07:00:00Z'),
    null,
  ]);
});

test('it keeps the endpoint and the text of a push out of the log lines and the pushed record', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);

  ctx.answers.set(PUSH_ORIGIN, () => new Response('the service says no', { status: 400 }));

  await ctx.addBed({ id: 'roses', text: 'Prune the quince' });
  await ctx.pass(30);

  const written = JSON.stringify([ctx.lines, await ctx.readOpenedLog()]);

  expect([
    ctx.lines.join('\n').includes(phone.registration.endpoint),
    written.includes('Prune the quince'),
    written.includes('the service says no'),
  ]).toStrictEqual([false, false, false]);
});

test('it sends a message at once, with a tag of its own and the link it is given', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);

  const sent = await ctx.actAs(null, 'notifications.send', { text: 'The greenhouse is open' });

  expect([sent, ctx.listReceived(phone)]).toMatchObject([
    { kind: 'done', value: { browsers: 1 } },
    [
      {
        text: 'The greenhouse is open',
        link: `${NIXIE_ORIGIN}/beds`,
        isLoud: true,
        tag: expect.stringMatching(/^nixie-message-/u),
      },
    ],
  ]);
});

test('it holds a message through quiet hours, and sends it when they end, after a restart too', async () => {
  const ctx = await setupTest({ startMs: Date.parse('2031-03-05T22:30:00Z') });

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);

  await ctx.actAs('phone', 'notifications.change-settings', {
    quietHours: { from: '22:00', until: '07:00' },
  });

  await ctx.actAs(null, 'notifications.send', { text: 'The greenhouse is open' });
  await ctx.pass(60);
  await ctx.restart();
  await ctx.skip(8 * HOUR_MS);

  const during = ctx.listReceived(phone).length;

  await ctx.skip(HOUR_MS / 2);
  await ctx.pass(1);

  expect([during, ctx.listReceived(phone)]).toMatchObject([
    0,
    [{ text: 'The greenhouse is open' }],
  ]);
});

test('it sends an urgent message within quiet hours', async () => {
  const ctx = await setupTest({ startMs: Date.parse('2031-03-05T22:30:00Z') });

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);

  await ctx.actAs('phone', 'notifications.change-settings', {
    quietHours: { from: '22:00', until: '07:00' },
  });

  await ctx.actAs(null, 'notifications.send', { text: 'The frost came early', urgent: true });

  expect(ctx.listReceived(phone)).toMatchObject([{ text: 'The frost came early' }]);
});

test('it sends a message while a page is on screen and while a call is live', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);

  ctx.world.shownAtMs = ctx.now();
  ctx.world.isCallLive = true;

  await ctx.actAs(null, 'notifications.send', { text: 'The greenhouse is open' });

  expect(ctx.listReceived(phone)).toHaveLength(1);
});

test('it says that no browser has notices on when a message has none to go to', async () => {
  const ctx = await setupTest();
  const sent = await ctx.actAs(null, 'notifications.send', { text: 'The greenhouse is open' });

  expect(sent).toMatchObject({
    kind: 'done',
    value: { browsers: 0, note: 'No browser has notices on, so nobody got it.' },
  });
});

test('it sends a card whose words are longer than one push holds, cut short', async () => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);
  await ctx.addBed({ id: 'roses', text: 'Sow '.repeat(3000) });
  await ctx.pass(30);

  expect(ctx.listReceived(phone)).toMatchObject([{ text: expect.stringMatching(/^Sow .*…$/u) }]);
});

test('it says that quiet hours hold a message, and when they end', async () => {
  const ctx = await setupTest({ startMs: Date.parse('2031-03-05T22:30:00Z') });

  await ctx.turnOn('phone', ctx.createBrowser());

  await ctx.actAs('phone', 'notifications.change-settings', {
    quietHours: { from: '22:00', until: '07:00' },
  });

  const sent = await ctx.actAs(null, 'notifications.send', { text: 'The greenhouse is open' });

  expect(sent).toMatchObject({
    kind: 'done',
    value: { browsers: 1, note: 'Quiet hours hold it until 07:00, and then it goes.' },
  });
});

test('it holds the next try of a message until quiet hours end, after two busy answers too', async () => {
  const ctx = await setupTest({ startMs: Date.parse('2031-03-05T21:58:00Z') });

  const phone = ctx.createBrowser();
  const desk = ctx.createBrowser(OTHER_PUSH_ORIGIN);

  await ctx.turnOn('desk', desk);
  await ctx.turnOn('phone', phone);

  await ctx.actAs('phone', 'notifications.change-settings', {
    quietHours: { from: '22:00', until: '07:00' },
  });

  ctx.answers.set(
    PUSH_ORIGIN,
    () => new Response(null, { status: 429, headers: { 'retry-after': '90' } }),
  );

  await ctx.actAs(null, 'notifications.send', { text: 'The greenhouse is open' });
  await ctx.pass(95);

  ctx.answers.delete(PUSH_ORIGIN);

  await ctx.pass(600);

  const during = ctx.listReceived(phone).length;

  await ctx.restart();
  await ctx.skip(9 * HOUR_MS);
  await ctx.pass(1);

  // The first two are the tries that the busy service turned away.
  expect([during, ctx.listReceived(phone).length, ctx.listReceived(desk).length]).toStrictEqual([
    2, 3, 1,
  ]);
});

test.each([
  { urgent: false, status: 429, tries: 3 },
  { urgent: true, status: 429, tries: 3 },
  { urgent: false, status: 503, tries: 1 },
])('it makes $tries message requests after HTTP $status with urgent=$urgent', async (example) => {
  const ctx = await setupTest();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);

  ctx.answers.set(PUSH_ORIGIN, () => new Response(null, { status: example.status }));

  await ctx.actAs(null, 'notifications.send', {
    text: 'Cover the seedlings',
    urgent: example.urgent,
  });

  await ctx.pass(240);
  await ctx.skip(HOUR_MS);

  expect(ctx.listReceived(phone)).toHaveLength(example.tries);
});

test('it keeps the notice history for cards and sealed messages', async () => {
  const ctx = await setupTest();

  await ctx.turnOn('phone', ctx.createBrowser());
  await ctx.actAs(null, 'notifications.send', { text: 'Prune the quince' });

  const log = await ctx.readOpenedLog();

  for (const kind of ['notifications.decided', 'notifications.message-asked']) {
    const event = log.find((entry) => entry.envelope.kind === kind);

    invariant(event, 'the browser got a notice');

    const forgot = await ctx.actAs(null, 'kernel.forget', { subject: event.envelope.subject });

    expect(forgot).toMatchObject({ kind: 'refused', refusal: { code: 'never-forgotten' } });
  }
});
