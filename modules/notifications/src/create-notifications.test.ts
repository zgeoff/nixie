import { expect, test } from 'bun:test';
import { HOUR_MS } from './test-utils/constants.ts';
import {
  NIXIE_ORIGIN,
  OTHER_PUSH_ORIGIN,
  PUSH_ORIGIN,
  startNotificationsHost,
} from './test-utils/start-notifications-host.ts';

test('it sends one alert for what came within the wait for more', async () => {
  const ctx = await startNotificationsHost();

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
    text: 'nixie has 2 things for you.',
    link: `${NIXIE_ORIGIN}/approvals`,
    isLoud: true,
  };

  expect([early, ctx.listReceived(phone), ctx.listReceived(desk)]).toStrictEqual([
    [],
    [alert],
    [alert],
  ]);
});

test('it counts what waits in every source', async () => {
  const ctx = await startNotificationsHost();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);

  ctx.world.paths.push({
    subject: { type: 'garden.bed', id: 'gravel' },
    sinceMs: ctx.now(),
    level: 'silent',
  });

  await ctx.addBed({ id: 'roses' });
  await ctx.pass(30);

  expect(ctx.listReceived(phone)).toStrictEqual([
    { text: 'nixie has 2 things for you.', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true },
  ]);
});

test('it takes both waits from its options', async () => {
  const ctx = await startNotificationsHost({ batchSeconds: 1, presenceSeconds: 5 });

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
  const ctx = await startNotificationsHost();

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

test('it hides the count from a browser that locks, also when its lock came after the change', async () => {
  const ctx = await startNotificationsHost();

  const phone = ctx.createBrowser();
  const desk = ctx.createBrowser();

  await ctx.turnOn('phone', phone);
  await ctx.turnOn('desk', desk);
  await ctx.addBed({ id: 'roses' });

  // The phone gains its lock between the change and the push.
  ctx.world.lockedSessions.add('phone');

  await ctx.pass(30);

  expect([ctx.listReceived(phone), ctx.listReceived(desk)]).toStrictEqual([
    [{ text: 'Open nixie for an update.', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true }],
    [{ text: 'nixie has 1 thing for you.', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true }],
  ]);
});

test('it silently replaces the count when an item goes, and says so when none is left', async () => {
  const ctx = await startNotificationsHost();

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
    { text: 'nixie has 2 things for you.', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true },
    { text: 'nixie has 1 thing for you.', link: `${NIXIE_ORIGIN}/approvals`, isLoud: false },
    { text: 'Nothing waits for you now.', link: `${NIXIE_ORIGIN}/approvals`, isLoud: false },
  ]);
});

test('it tells every browser that nothing waits once any got a count, and none before', async () => {
  const ctx = await startNotificationsHost();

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
  const ctx = await startNotificationsHost();

  const phone = ctx.createBrowser();

  await ctx.addBed({ id: 'roses' });
  await ctx.turnOn('phone', phone);
  await ctx.pass(60);

  const before = ctx.listReceived(phone).length;

  await ctx.addBed({ id: 'beans' });
  await ctx.pass(30);

  expect([before, ctx.listReceived(phone)]).toStrictEqual([
    0,
    [{ text: 'nixie has 2 things for you.', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true }],
  ]);
});

test('it alerts for an item found late, though it is older than the last notice', async () => {
  const ctx = await startNotificationsHost();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);
  await ctx.addBed({ id: 'roses' });
  await ctx.pass(30);
  await ctx.addBed({ id: 'late-backup', sinceMs: ctx.now() - 24 * HOUR_MS });
  await ctx.pass(30);

  expect(ctx.listReceived(phone)).toStrictEqual([
    { text: 'nixie has 1 thing for you.', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true },
    { text: 'nixie has 2 things for you.', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true },
  ]);
});

test('it looks again at the time a source names, with no event', async () => {
  const ctx = await startNotificationsHost();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);

  ctx.world.nextAtMs = ctx.now() + 40_000;

  await ctx.touchBeds();

  ctx.world.beds.push({
    subject: { type: 'garden.bed', id: 'returned' },
    sinceMs: ctx.now() + 40_000,
    level: 'alert',
  });

  await ctx.pass(69);

  const early = ctx.listReceived(phone).length;

  await ctx.pass(1);

  expect([early, ctx.listReceived(phone).length]).toStrictEqual([0, 1]);
});

test('it holds an alert through quiet hours, and still sends it after a restart in between', async () => {
  const ctx = await startNotificationsHost({ startMs: Date.parse('2031-03-05T22:30:00Z') });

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
    [{ text: 'nixie has 1 thing for you.', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true }],
  ]);
});

test('it alerts when quiet hours end for a card that came back in them with no event', async () => {
  const ctx = await startNotificationsHost({ startMs: Date.parse('2031-03-05T22:30:00Z') });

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
  });

  await ctx.skip(HOUR_MS);
  await ctx.pass(60);

  const during = ctx.listReceived(phone);

  await ctx.skip(8 * HOUR_MS);
  await ctx.pass(30);

  expect([during, ctx.listReceived(phone)]).toStrictEqual([
    [],
    [{ text: 'nixie has 1 thing for you.', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true }],
  ]);
});

test('it sends nothing at the end of quiet hours for a card that was answered in them', async () => {
  const ctx = await startNotificationsHost({ startMs: Date.parse('2031-03-05T22:30:00Z') });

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
  const ctx = await startNotificationsHost({ startMs: Date.parse('2031-03-05T22:30:00Z') });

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
    [{ text: 'nixie has 1 thing for you.', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true }],
    false,
  ]);
});

test('it drops a held alert once nothing waits, so a silent item afterwards makes no sound', async () => {
  const ctx = await startNotificationsHost({ startMs: Date.parse('2031-03-05T22:30:00Z') });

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
    [{ text: 'nixie has 1 thing for you.', link: `${NIXIE_ORIGIN}/approvals`, isLoud: false }],
    false,
  ]);
});

test('it says at once that nothing waits when a held alert drops and a count was told', async () => {
  const ctx = await startNotificationsHost({ startMs: Date.parse('2031-03-05T21:58:00Z') });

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
    { text: 'nixie has 1 thing for you.', link, isLoud: true },
    { text: 'Nothing waits for you now.', link, isLoud: false },
  ]);
});

test('it holds an alert that went late for quiet hours once its urgent item was answered', async () => {
  const ctx = await startNotificationsHost({ startMs: Date.parse('2031-03-05T23:00:00Z') });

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
    { text: 'nixie has 1 thing for you.', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true },
  ]);
});

test('it sends an urgent item through quiet hours, and once only', async () => {
  const ctx = await startNotificationsHost({ startMs: Date.parse('2031-03-05T22:30:00Z') });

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
    [{ text: 'nixie has 1 thing for you.', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true }],
    1,
  ]);
});

test('it sends nothing while a call is live, and sends the count once the call ends', async () => {
  const ctx = await startNotificationsHost();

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

test('it holds a first silent count while a page is on screen, and replaces a told one at once', async () => {
  const ctx = await startNotificationsHost();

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
      { text: 'nixie has 1 thing for you.', link: `${NIXIE_ORIGIN}/approvals`, isLoud: false },
      { text: 'nixie has 2 things for you.', link: `${NIXIE_ORIGIN}/approvals`, isLoud: false },
    ],
  ]);
});

test('it forgets a browser that the push service says is gone', async () => {
  const ctx = await startNotificationsHost();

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
  const ctx = await startNotificationsHost();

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

test('it tries again after the wait that a busy push service names, and counts again', async () => {
  const ctx = await startNotificationsHost();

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
    { text: 'nixie has 2 things for you.', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true },
    { text: 'nixie has 1 thing for you.', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true },
  ]);
});

test('it tells every browser the same count once a busy push service took an older one late', async () => {
  const ctx = await startNotificationsHost();

  const phone = ctx.createBrowser();
  const desk = ctx.createBrowser(OTHER_PUSH_ORIGIN);

  await ctx.turnOn('phone', phone);
  await ctx.turnOn('desk', desk);

  ctx.answers.set(
    OTHER_PUSH_ORIGIN,
    () => new Response(null, { status: 429, headers: { 'retry-after': '60' } }),
  );

  await ctx.addBed({ id: 'roses' });
  await ctx.addBed({ id: 'beans' });
  await ctx.pass(89);
  await ctx.removeBed('roses');

  ctx.answers.delete(OTHER_PUSH_ORIGIN);

  await ctx.pass(60);

  const one = {
    text: 'nixie has 1 thing for you.',
    link: `${NIXIE_ORIGIN}/approvals`,
    isLoud: false,
  };

  expect([ctx.listReceived(phone), ctx.listReceived(desk).at(-1)]).toStrictEqual([
    [{ ...one, text: 'nixie has 2 things for you.', isLoud: true }, one],
    one,
  ]);
});

test('it corrects a browser that a late push told of a card that has gone since', async () => {
  const ctx = await startNotificationsHost();

  const phone = ctx.createBrowser();
  const desk = ctx.createBrowser(OTHER_PUSH_ORIGIN);

  await ctx.turnOn('phone', phone);
  await ctx.turnOn('desk', desk);

  ctx.answers.set(
    OTHER_PUSH_ORIGIN,
    () => new Response(null, { status: 429, headers: { 'retry-after': '60' } }),
  );

  await ctx.addBed({ id: 'roses' });
  await ctx.pass(89);
  await ctx.addBed({ id: 'moss', level: 'silent' });

  ctx.answers.delete(OTHER_PUSH_ORIGIN);

  await ctx.pass(1);
  await ctx.removeBed('moss');
  await ctx.pass(60);

  expect(ctx.listReceived(desk).at(-1)).toStrictEqual({
    text: 'nixie has 1 thing for you.',
    link: `${NIXIE_ORIGIN}/approvals`,
    isLoud: false,
  });
});

test('it never repeats a push that may have arrived when a page holds the push of another browser', async () => {
  const ctx = await startNotificationsHost();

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

test('it says nothing of an empty count that no browser was told, when its first push went late', async () => {
  const ctx = await startNotificationsHost();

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
  const ctx = await startNotificationsHost();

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
    { text: 'nixie has 1 thing for you.', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true },
  ]);
});

test('it still alerts for a card whose alert waits for a busy push service when another card goes', async () => {
  const ctx = await startNotificationsHost();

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
    { text: 'nixie has 1 thing for you.', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true },
  ]);
});

test('it sends a push at the next start when nixie stops between the notice and the push', async () => {
  const ctx = await startNotificationsHost();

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

test.each([
  {
    title: 'a page is on screen',
    hold: (ctx: Awaited<ReturnType<typeof startNotificationsHost>>) => {
      ctx.world.shownAtMs = ctx.now();
    },
    lift: () => {},
  },
  {
    title: 'a call is live',
    hold: (ctx: Awaited<ReturnType<typeof startNotificationsHost>>) => {
      ctx.world.isCallLive = true;
    },
    lift: (ctx: Awaited<ReturnType<typeof startNotificationsHost>>) => {
      ctx.world.isCallLive = false;
    },
  },
])('it sends no second try while $title, and tells the browser afterwards', async (row) => {
  const ctx = await startNotificationsHost();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);

  ctx.answers.set(PUSH_ORIGIN, () => new Response(null, { status: 429 }));

  await ctx.addBed({ id: 'roses' });
  await ctx.pass(30);

  ctx.answers.delete(PUSH_ORIGIN);
  row.hold(ctx);

  await ctx.pass(90);

  const during = ctx.posted.length;

  row.lift(ctx);

  await ctx.pass(90);

  expect([during, ctx.posted.length]).toStrictEqual([1, 2]);
});

test('it never repeats a push that the push service refuses for good', async () => {
  const ctx = await startNotificationsHost();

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
  const ctx = await startNotificationsHost();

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

test('it forgets the browser of a session that ends, and keeps the others', async () => {
  const ctx = await startNotificationsHost();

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
  const ctx = await startNotificationsHost();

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
  const ctx = await startNotificationsHost();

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

test('it replaces the count of a browser that registered again', async () => {
  const ctx = await startNotificationsHost();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);
  await ctx.addBed({ id: 'roses' });
  await ctx.pass(30);
  await ctx.turnOn('phone', phone);
  await ctx.removeBed('roses');
  await ctx.pass(30);

  expect(ctx.listReceived(phone)).toStrictEqual([
    { text: 'nixie has 1 thing for you.', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true },
    { text: 'Nothing waits for you now.', link: `${NIXIE_ORIGIN}/approvals`, isLoud: false },
  ]);
});

test('it refuses a session that ended and a caller with no session', async () => {
  const ctx = await startNotificationsHost();

  ctx.world.endedSessions.add('phone');

  const ended = await ctx.turnOn('phone', ctx.createBrowser());
  const none = await ctx.actAs(null, 'notifications.turn-on', ctx.createBrowser().registration);

  expect([ended, none]).toMatchObject([
    { kind: 'refused', refusal: { code: 'no-session' } },
    { kind: 'refused', refusal: { code: 'no-session' } },
  ]);
});

test('it goes on with a push that a crash left before it went', async () => {
  const ctx = await startNotificationsHost();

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
  const ctx = await startNotificationsHost();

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
  const ctx = await startNotificationsHost();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);
  await ctx.actAs('phone', 'kernel.pause', {});
  await ctx.addBed({ id: 'roses' });
  await ctx.pass(30);

  expect(ctx.listReceived(phone)).toHaveLength(1);
});

test('it asks once when no rule lets a push go, and names the push service alone', async () => {
  const ctx = await startNotificationsHost({ asksForPush: true });

  await ctx.turnOn('phone', ctx.createBrowser());
  await ctx.addBed({ id: 'roses' });
  await ctx.pass(120);

  const questions = await ctx.actAs(null, 'kernel.questions', { state: 'open' });

  expect([ctx.posted, questions]).toMatchObject([
    [],
    {
      value: [
        {
          description: {
            value: {
              sentence: 'Send one of your browsers a notification',
              fields: [{ label: 'Contacts', value: PUSH_ORIGIN }],
            },
          },
        },
      ],
    },
  ]);
});

test('it rings every browser at once, through quiet hours and a page on screen, and tells how many it reached', async () => {
  const ctx = await startNotificationsHost({ startMs: Date.parse('2031-03-05T23:00:00Z') });

  const phone = ctx.createBrowser();
  const desk = ctx.createBrowser();

  await ctx.turnOn('phone', phone);
  await ctx.turnOn('desk', desk);

  await ctx.actAs('phone', 'notifications.change-settings', {
    quietHours: { from: '22:00', until: '07:00' },
  });

  ctx.world.shownAtMs = ctx.now();

  await ctx.ring({ link: '/call?ring=cq4t7w', endsAtMs: ctx.now() + 25_000 });

  const ring = {
    text: 'nixie is calling',
    link: `${NIXIE_ORIGIN}/call?ring=cq4t7w`,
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
])('it rings $title, and sends the count that it holds there afterwards', async (row) => {
  const ctx = await startNotificationsHost({ startMs: row.startMs });

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);
  await ctx.actAs('phone', 'notifications.change-settings', { quietHours: row.quietHours });

  ctx.world.shownAtMs = row.isShown ? ctx.now() : null;

  await ctx.addBed({ id: 'roses' });
  await ctx.pass(40);
  await ctx.ring({ link: '/call?ring=cq4t7w', endsAtMs: ctx.now() + 25_000 });

  const held = ctx.listReceived(phone);

  await ctx.skip(8 * HOUR_MS);
  await ctx.pass(40);

  const ring = {
    text: 'nixie is calling',
    link: `${NIXIE_ORIGIN}/call?ring=cq4t7w`,
    isLoud: true,
  };

  expect([held, ctx.listReceived(phone)]).toStrictEqual([
    [ring],
    [ring, { text: 'nixie has 1 thing for you.', link: `${NIXIE_ORIGIN}/approvals`, isLoud: true }],
  ]);
});

test('it completes a ring whose browser the push service refuses, with one try', async () => {
  const ctx = await startNotificationsHost();

  await ctx.turnOn('phone', ctx.createBrowser());

  ctx.answers.set(PUSH_ORIGIN, () => new Response(null, { status: 503 }));

  await ctx.ring({ link: '/call?ring=cq4t7w', endsAtMs: ctx.now() + 25_000 });
  await ctx.pass(40);

  expect([ctx.posted.length, ctx.world.rung]).toMatchObject([1, [{ reached: 0 }]]);
});

test('it sends nothing for a ring that ended, and completes it', async () => {
  const ctx = await startNotificationsHost();

  await ctx.turnOn('phone', ctx.createBrowser());

  ctx.world.isRinging = false;

  await ctx.ring({ link: '/call?ring=cq4t7w', endsAtMs: ctx.now() + 25_000 });

  expect([ctx.posted, ctx.world.rung]).toMatchObject([[], [{ reached: 0 }]]);
});

test('it completes a ring whose browser signs out before its push goes', async () => {
  const ctx = await startNotificationsHost();

  const phone = ctx.createBrowser();
  const desk = ctx.createBrowser();

  await ctx.turnOn('phone', phone);
  await ctx.turnOn('desk', desk);
  await ctx.ring({ link: '/call?ring=cq4t7w', endsAtMs: ctx.now() + 25_000 }, 'desk');

  expect([
    ctx.listReceived(phone).length,
    ctx.listReceived(desk).length,
    ctx.world.rung,
  ]).toMatchObject([1, 0, [{ reached: 1 }]]);
});

test('it reaches nobody with a ring when no browser is on', async () => {
  const ctx = await startNotificationsHost();

  await ctx.ring({ link: '/call?ring=cq4t7w', endsAtMs: ctx.now() + 25_000 });

  expect(ctx.world.rung).toMatchObject([{ reached: 0 }]);
});

test('it reads what the page shows', async () => {
  const ctx = await startNotificationsHost();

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
  const ctx = await startNotificationsHost();
  const changed = await ctx.actAs('phone', 'notifications.change-settings', row.change);

  expect(changed).toMatchObject({ kind: 'invalid' });
});

test('it clears quiet hours, and tells the calls when they end', async () => {
  const ctx = await startNotificationsHost({ startMs: Date.parse('2031-03-05T22:30:00Z') });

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
  const ctx = await startNotificationsHost();

  const phone = ctx.createBrowser();

  await ctx.turnOn('phone', phone);

  ctx.answers.set(PUSH_ORIGIN, () => new Response('the service says no', { status: 400 }));

  await ctx.addBed({ id: 'roses' });
  await ctx.pass(30);

  const written = JSON.stringify([ctx.lines, await ctx.readOpenedLog()]);

  expect([
    ctx.lines.join('\n').includes(phone.registration.endpoint),
    written.includes('things for you'),
    written.includes('the service says no'),
  ]).toStrictEqual([false, false, false]);
});
