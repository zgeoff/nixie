import { expect, test } from 'bun:test';
import type { Ruling } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { keptSandbox } from './kept-sandbox.ts';
import { sandboxes } from './sandboxes.ts';
import { readSandboxRows } from './state/read-sandbox-rows.ts';
import { buildPress, buildStudio, buildTill, createFakeRuntime } from './test-utils/index.ts';
import type { RuntimeMoment } from './test-utils/index.ts';
import type { SandboxFailure } from './types.ts';

async function setupTest() {
  const fake = createFakeRuntime();
  const failures: SandboxFailure[] = [];
  const settings = { image: 'studio:1', slots: 2, hasStudio: true };

  const asks = new Set<string>();

  // Never answers once it gets there, as a process that died does.
  const cut: { at: string | null; reached: PromiseWithResolvers<void> } = {
    at: null,
    reached: Promise.withResolvers(),
  };

  const reach = (moment: string): Promise<void> => {
    if (moment !== cut.at) {
      return Promise.resolve();
    }

    cut.reached.resolve();

    return new Promise(() => {});
  };

  fake.at = reach;

  const time: { now: () => number } = { now: () => 0 };

  const build = () => {
    const studio = buildStudio({
      image: settings.image,
      clock: { now: () => time.now(), sleep: () => Promise.resolve() },
      at: reach,
    });

    const press = buildPress({ slots: settings.slots });

    // A model's guest, which something other than a feature opens.
    const guest = keptSandbox({
      name: 'guest',
      image: 'guest:1',
      limits: { vcpus: 1, memoryMiB: 384, diskMiB: 4096 },
      answer: () => Promise.resolve(new Response()),
    });

    const service = sandboxes({
      runtime: fake.runtime,
      lent: { model: guest },
      onFailure: (failure) => {
        failures.push(failure);
      },
    });

    return {
      studio,
      press,
      guest,
      service,
      features: [
        ...(settings.hasStudio ? [studio.feature, buildTill(studio.desktop)] : []),
        press.feature,
      ],
    };
  };

  const current = { parts: build() };

  const first = await startTestHost({
    features: current.parts.features,
    services: [current.parts.service],
    policy: (_wired, input) => {
      const ruling: Ruling =
        input.check.kind === 'new' && asks.has(input.operation)
          ? { kind: 'ask', reason: { text: 'asks', credits: [] } }
          : { kind: 'allow', reason: { text: 'fine', credits: [] } };

      return Promise.resolve(ruling);
    },
  });

  const running = { host: first };

  time.now = first.clock.now;

  return {
    fake,
    failures,
    settings,
    asks,
    cut,
    clock: first.clock,
    getParts: () => current.parts,
    getHost: () => running.host,
    cleanUp: () => running.host.runWorker('sandboxes.clean-up'),
    restart: async () => {
      cut.at = null;
      cut.reached = Promise.withResolvers();
      current.parts = build();

      running.host = await running.host.restart(current.parts.features, [current.parts.service]);
    },
    readNotes: async () => {
      const owner = current.parts.service.owner;

      invariant(owner !== undefined, 'the service has an owner');

      const rows = await running.host.read(owner, (tx) => readSandboxRows(tx));

      return rows.map((row) => `${row.kind} ${row.state}`);
    },
    listHeld: () =>
      [...fake.held.values()].map(
        (sandbox) => `${sandbox.spec.image} ${sandbox.isAwake ? 'awake' : 'asleep'}`,
      ),
    useOnce: async () => {
      const box = await current.parts.press.runs.open();

      await box.close();
    },
    write: async (path: string, text: string) => {
      await current.parts.studio.desktop.write(path, text);
    },
  };
}

test('it destroys a one-off sandbox and its note when it closes', async () => {
  const ctx = await setupTest();
  const box = await ctx.getParts().press.runs.open();

  await box.close();
  await box.close();

  const notes = await ctx.readNotes();

  expect({ held: ctx.listHeld(), notes }).toStrictEqual({ held: [], notes: [] });
});

test('it destroys a one-off sandbox when the signal of its use aborts', async () => {
  const ctx = await setupTest();

  const stop = new AbortController();

  await ctx.getParts().press.runs.open({ signal: stop.signal });

  stop.abort();

  await waitFor(() => {
    expect(ctx.fake.held.size).toBe(0);
  });

  expect(ctx.listHeld()).toStrictEqual([]);
});

test('it opens no more one-off sandboxes at once than the slots, and the next once one closes', async () => {
  const ctx = await setupTest();

  const runs = ctx.getParts().press.runs;

  const first = await runs.open();

  await runs.open();

  const third = runs.open();

  await ctx.readNotes();

  const heldBefore = ctx.fake.held.size;

  await first.close();

  await third;

  expect({ heldBefore, heldAfter: ctx.fake.held.size }).toStrictEqual({
    heldBefore: 2,
    heldAfter: 2,
  });
});

test('it destroys a sandbox that the runtime makes after its caller gave up', async () => {
  const ctx = await setupTest();

  const made = Promise.withResolvers<void>();
  const asked = Promise.withResolvers<void>();

  ctx.fake.at = (moment) => {
    if (moment !== 'create') {
      return Promise.resolve();
    }

    asked.resolve();

    return made.promise;
  };

  const opening = ctx.getParts().press.runs.open();
  const outcome = Promise.allSettled([opening]);

  await asked.promise;

  ctx.clock.advance(120_000);

  const [answer] = await outcome;

  made.resolve();

  await waitFor(async () => {
    const notes = await ctx.readNotes();

    expect(notes).toStrictEqual([]);
  });

  expect({ answer: answer.status, held: ctx.listHeld() }).toStrictEqual({
    answer: 'rejected',
    held: [],
  });
});

test.each([
  { moment: 'create' },
  { moment: 'created' },
  { moment: 'destroy' },
  { moment: 'destroyed' },
])('it leaves no one-off sandbox when nixie dies at $moment', async (row) => {
  const ctx = await setupTest();

  ctx.cut.at = row.moment;
  void ctx.useOnce();

  await ctx.cut.reached.promise;

  await ctx.restart();
  await ctx.cleanUp();

  const notes = await ctx.readNotes();

  expect({ held: ctx.listHeld(), notes }).toStrictEqual({ held: [], notes: [] });
});

test('it leaves no one-off sandbox when nixie dies while it is in use', async () => {
  const ctx = await setupTest();

  await ctx.getParts().press.runs.open();
  await ctx.restart();
  await ctx.cleanUp();

  const notes = await ctx.readNotes();

  expect({ held: ctx.listHeld(), notes }).toStrictEqual({ held: [], notes: [] });
});

test('it leaves a one-off sandbox alone while it is in use', async () => {
  const ctx = await setupTest();

  await using box = await ctx.getParts().press.runs.open();

  await ctx.cleanUp();

  const ran = await box.exec({ argv: ['true'] });

  expect(ran.code).toBe(0);
});

test('it tries again to destroy a sandbox that would not go, and reports it', async () => {
  const ctx = await setupTest();
  const box = await ctx.getParts().press.runs.open();

  ctx.fake.at = (moment) =>
    moment === 'destroy' ? Promise.reject(new Error('busy')) : Promise.resolve();

  await box.close();

  const notes = await ctx.readNotes();

  ctx.fake.at = () => Promise.resolve();

  await ctx.cleanUp();

  expect({
    notes,
    doing: ctx.failures.map((failure) => failure.doing),
    held: ctx.listHeld(),
  }).toStrictEqual({ notes: ['press.run leaving'], doing: ['destroy'], held: [] });
});

test('it shares a kept sandbox between those who open it, and puts it to sleep after the last', async () => {
  const ctx = await setupTest();

  const guest = ctx.getParts().guest;

  const first = await guest.open('thread-1');
  const second = await guest.open('thread-1');

  await first.close();

  const between = ctx.listHeld();

  await second.close();

  expect({ between, after: ctx.listHeld() }).toStrictEqual({
    between: ['guest:1 awake'],
    after: ['guest:1 asleep'],
  });
});

test('it wakes a kept sandbox with its files after a restart', async () => {
  const ctx = await setupTest();

  await ctx.write('profile', 'signed in');
  await ctx.restart();
  await ctx.cleanUp();

  const asleep = ctx.listHeld();

  const profile = await ctx.getParts().studio.read('profile');

  expect({ asleep, profile, held: ctx.listHeld() }).toStrictEqual({
    asleep: ['studio:1 asleep'],
    profile: 'signed in',
    held: ['studio:1 awake'],
  });
});

test('it carries a kept sandbox over to a new image, then destroys the old one', async () => {
  const ctx = await setupTest();

  await ctx.write('profile', 'signed in');

  ctx.settings.image = 'studio:2';

  await ctx.restart();

  const profile = await ctx.getParts().studio.read('profile');
  const isNew = await ctx.getParts().studio.readIsNew();

  expect({ profile, isNew, held: ctx.listHeld() }).toStrictEqual({
    profile: 'signed in',
    isNew: false,
    held: ['studio:2 awake'],
  });
});

test.each([
  { moment: 'open' },
  { moment: 'create' },
  { moment: 'created' },
  { moment: 'carried' },
  { moment: 'destroy' },
  { moment: 'destroyed' },
])('it loses nothing when nixie dies at $moment of an image change', async (row) => {
  const ctx = await setupTest();

  await ctx.write('profile', 'signed in');

  ctx.settings.image = 'studio:2';

  await ctx.restart();

  ctx.cut.at = row.moment;
  void ctx.getParts().studio.read('profile');

  await ctx.cut.reached.promise;

  await ctx.restart();
  await ctx.cleanUp();

  const profile = await ctx.getParts().studio.read('profile');
  const notes = await ctx.readNotes();

  expect({ profile, held: ctx.listHeld(), notes }).toStrictEqual({
    profile: 'signed in',
    held: ['studio:2 awake'],
    notes: ['studio.desktop ready'],
  });
});

test('it keeps the old sandbox when the carry-over fails, and tries again at the next use', async () => {
  const ctx = await setupTest();

  await ctx.write('profile', 'signed in');

  ctx.settings.image = 'studio:2';

  await ctx.restart();

  // The old one stops answering as its files are read.
  ctx.fake.at = (moment: RuntimeMoment) => {
    if (moment === 'created') {
      for (const sandbox of ctx.fake.held.values()) {
        sandbox.isAwake = sandbox.spec.image === 'studio:2';
      }
    }

    return Promise.resolve();
  };

  const [failed] = await Promise.allSettled([ctx.getParts().studio.read('profile')]);

  const held = ctx.listHeld();

  ctx.fake.at = () => Promise.resolve();

  const profile = await ctx.getParts().studio.read('profile');

  expect({ failed: failed.status, held, profile, after: ctx.listHeld() }).toStrictEqual({
    failed: 'rejected',
    held: ['studio:1 asleep'],
    profile: 'signed in',
    after: ['studio:2 awake'],
  });
});

test('it never touches a sandbox that it has no note of', async () => {
  const ctx = await setupTest();

  ctx.fake.held.set('another-installation', {
    spec: {
      image: 'other:1',
      limits: { vcpus: 1, memoryMiB: 128, diskMiB: 1024 },
      network: 'none',
    },
    files: new Map(),
    isAwake: true,
  });

  await ctx.cleanUp();

  expect(ctx.listHeld()).toStrictEqual(['other:1 awake']);
});

test('it keeps a desktop whose feature was left out, and gives it back when the feature returns', async () => {
  const ctx = await setupTest();

  await ctx.write('profile', 'signed in');

  ctx.settings.hasStudio = false;

  await ctx.restart();

  ctx.clock.advance(30 * 24 * 60 * 60 * 1000);

  await ctx.cleanUp();

  const without = ctx.listHeld();

  ctx.settings.hasStudio = true;

  await ctx.restart();

  const profile = await ctx.getParts().studio.read('profile');

  expect({ without, profile }).toStrictEqual({
    without: ['studio:1 asleep'],
    profile: 'signed in',
  });
});

test('it makes a new sandbox, and says so, when the runtime lost the kept one', async () => {
  const ctx = await setupTest();

  await ctx.write('profile', 'signed in');
  await ctx.restart();

  ctx.fake.held.clear();

  const isNew = await ctx.getParts().studio.readIsNew();
  const notes = await ctx.readNotes();

  expect({ isNew, notes }).toStrictEqual({ isNew: true, notes: ['studio.desktop ready'] });
});

test('it destroys a kept sandbox with nothing that matters once nobody opened it for a day', async () => {
  const ctx = await setupTest();
  const box = await ctx.getParts().guest.open('thread-1');

  await box.close();

  ctx.clock.advance(24 * 60 * 60 * 1000 - 1);

  await ctx.cleanUp();

  const before = ctx.listHeld();

  ctx.clock.advance(1);

  await ctx.cleanUp();

  expect({ before, after: ctx.listHeld() }).toStrictEqual({
    before: ['guest:1 asleep'],
    after: [],
  });
});

test('it destroys a kept sandbox that was given up, even while it is open, and starts anew', async () => {
  const ctx = await setupTest();

  await ctx.write('profile', 'signed in');

  await ctx
    .getHost()
    .write(ctx.getParts().studio.feature, (tx) => ctx.getParts().studio.remove(tx.wired));

  await ctx.cleanUp();

  const held = ctx.listHeld();

  await ctx.restart();

  const isNew = await ctx.getParts().studio.readIsNew();

  expect({ held, isNew }).toStrictEqual({ held: [], isNew: true });
});

test('it gives nobody a sandbox whose key was given up while it was being made', async () => {
  const ctx = await setupTest();

  const making = Promise.withResolvers<void>();

  ctx.fake.at = (moment) => (moment === 'created' ? making.promise : Promise.resolve());

  const opening = Promise.allSettled([ctx.getParts().studio.readIsNew()]);

  await waitFor(() => {
    expect(ctx.fake.held.size).toBe(1);
  });

  await ctx
    .getHost()
    .write(ctx.getParts().studio.feature, (tx) => ctx.getParts().studio.remove(tx.wired));

  making.resolve();

  const [answer] = await opening;
  const notes = await ctx.readNotes();

  expect({ answer: answer.status, held: ctx.listHeld(), notes }).toStrictEqual({
    answer: 'rejected',
    held: [],
    notes: [],
  });
});

test('it cleans up nothing while all of nixie is paused, as after a restore', async () => {
  const ctx = await setupTest();

  await ctx.getParts().press.runs.open();
  await ctx.restart();
  await ctx.getHost().capability().act('kernel.pause', {});
  await ctx.cleanUp();

  const paused = ctx.listHeld();

  await ctx.getHost().capability().act('kernel.resume', {});
  await ctx.cleanUp();

  expect({ paused, resumed: ctx.listHeld() }).toStrictEqual({
    paused: ['press:1 awake'],
    resumed: [],
  });
});

test('it keeps every feature that uses the desktop waiting while a person has it, then goes on', async () => {
  const ctx = await setupTest();

  const you = ctx.getHost().capability();

  await ctx.write('paid', 'nothing yet');
  await you.act('studio.take', {});

  const clicked = await you.act('studio.click', { words: 'north' });
  const paid = await you.act('till.pay', { order: 'seeds' });
  const typed = await you.act('studio.type', { words: 'hello' });
  const during = await ctx.getParts().studio.read('paid');

  await you.act('studio.give-back', {});

  await waitFor(async () => {
    const order = await ctx.getParts().studio.read('paid');

    expect(order).toBe('seeds');
  });

  expect({
    clicked: clicked.kind,
    paid: paid.kind,
    typed: typed.kind,
    during,
  }).toStrictEqual({
    clicked: 'sending',
    paid: 'sending',
    typed: 'refused',
    during: 'nothing yet',
  });
});

test('it keeps the desktop awake while a question about it waits', async () => {
  const ctx = await setupTest();

  const you = ctx.getHost().capability();

  ctx.asks.add('till.pay');

  await ctx.write('tab', 'the checkout');

  const asked = await you.act('till.pay', { order: 'seeds' });

  ctx.clock.advance(30 * 60 * 1000);

  await ctx.getHost().runWorker('studio.rest');

  const waiting = ctx.listHeld();

  invariant(asked.kind === 'asked', 'the payment asks');

  await you.act('kernel.answer', {
    questionID: asked.questionID,
    choice: 'reject',
    seenDescriptionVersion: null,
  });

  await ctx.getHost().runWorker('studio.rest');

  expect({ waiting, answered: ctx.listHeld() }).toStrictEqual({
    waiting: ['studio:1 awake'],
    answered: ['studio:1 asleep'],
  });
});

test('it keeps the desktop awake while a person watches it or has it', async () => {
  const ctx = await setupTest();

  const you = ctx.getHost().capability();

  const stopWatching = await ctx.getParts().studio.watch();

  ctx.clock.advance(30 * 60 * 1000);

  await ctx.getHost().runWorker('studio.rest');

  const watched = ctx.listHeld();

  await you.act('studio.take', {});

  stopWatching();

  ctx.clock.advance(30 * 60 * 1000);

  await ctx.getHost().runWorker('studio.rest');

  const taken = ctx.listHeld();

  await you.act('studio.give-back', {});
  await ctx.getHost().runWorker('studio.rest');

  expect({ watched, taken, after: ctx.listHeld() }).toStrictEqual({
    watched: ['studio:1 awake'],
    taken: ['studio:1 awake'],
    after: ['studio:1 asleep'],
  });
});
