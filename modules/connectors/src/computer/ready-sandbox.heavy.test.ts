import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSandboxSpec, sandboxSizes } from '@heynixie/sandbox';
import type { Sandbox } from '@heynixie/sandbox';
import { ignoreRejection } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { buildStubSandboxAdapter } from '../test-utils/build-stub-sandbox-adapter';
import { makeFolderExec, readDiskFiles } from '../test-utils/make-folder-exec';
import type { DesktopDiskSeed } from '../test-utils/seed-desktop-disk';
import { seedDesktopDisk } from '../test-utils/seed-desktop-disk';
import { computerOwner, legacyComputerOwners } from './computer-owner';
import { probeCopyIncomplete } from './probe-copy-incomplete';
import { startComputer } from './start-computer';
import { writeCopyState } from './write-copy-state';

async function setupTest() {
  const root = await mkdtemp(join(tmpdir(), 'ready-sandbox-'));

  onTestFinished(() => rm(root, { recursive: true, force: true }));

  const lost: { path: string | null } = { path: null };

  // while held, an exec that archives waits until the test lets it go or its signal aborts
  const hold = { isHeld: false, waiting: Promise.withResolvers<void>() };
  const reached = Promise.withResolvers<void>();
  const folderExec = makeFolderExec(root, { loseWrite: (path) => path === lost.path });
  const events: { event: string; fields: unknown }[] = [];
  const clock = createFakeClock({ startMs: 1_000_000 });

  // while a state is named, a write of that copy state waits until the test resolves it
  const marker: {
    heldState: string | null;
    reached: PromiseWithResolvers<void>;
    released: PromiseWithResolvers<void>;
  } = {
    heldState: null,
    reached: Promise.withResolvers<void>(),
    released: Promise.withResolvers<void>(),
  };

  const stub = buildStubSandboxAdapter(() => Promise.resolve(0), {
    isSuspendable: true,
    exec: async (command, execContext, signal) => {
      if (hold.isHeld && command.argv.includes('--create')) {
        reached.resolve();

        signal?.addEventListener('abort', () => {
          hold.waiting.reject(signal.reason);
        });

        await hold.waiting.promise;
      }

      return folderExec(command, execContext);
    },
  });

  const woken: string[] = [];
  const slept: string[] = [];

  // while held, a wake or a list waits until the test resolves it
  const waking = {
    isHeld: false,
    reached: Promise.withResolvers<void>(),
    released: Promise.withResolvers<void>(),
  };

  const listing = { isHeld: false, released: Promise.withResolvers<void>() };

  // while held, a create waits until the test resolves it
  const creating = {
    isHeld: false,
    reached: Promise.withResolvers<void>(),
    released: Promise.withResolvers<void>(),
  };

  const toTracked = (sandbox: Sandbox): Sandbox => ({
    ...sandbox,
    suspension: {
      kind: 'memory',
      sleep: () => {
        slept.push(sandbox.id);

        return Promise.resolve();
      },
      wake: async () => {
        woken.push(sandbox.id);

        if (waking.isHeld) {
          waking.reached.resolve();

          await waking.released.promise;
        }
      },
    },
    copyIn: async (files) => {
      const states = files.map((entry) => new TextDecoder().decode(entry.content));

      if (marker.heldState !== null && states.includes(marker.heldState)) {
        marker.reached.resolve();

        await marker.released.promise;
      }

      await sandbox.copyIn(files);
    },
  });

  const adapter: typeof stub = {
    ...stub,
    create: async (spec) => {
      if (creating.isHeld) {
        creating.reached.resolve();

        await creating.released.promise;
      }

      const sandbox = await stub.create(spec);

      return toTracked(sandbox);
    },
    list: async (owner) => {
      if (listing.isHeld) {
        await listing.released.promise;
      }

      const sandboxes = await stub.list(owner);

      return sandboxes.map((sandbox) => toTracked(sandbox));
    },
  };

  const startImage = (image: string) => {
    const computer = startComputer({
      adapter,
      image,
      argv: ['guest'],
      scans: {
        scan: () => Promise.resolve({ kind: 'pass' as const }),
        scanText: () => Promise.resolve({ kind: 'pass' as const }),
        scanCookies: () => Promise.resolve({ kind: 'pass' as const }),
      },
      deniedRanges: [],
      timeZone: 'UTC',
      logger: (event, fields) => {
        events.push({ event, fields });
      },
      clock,
    });

    onTestFinished(() => computer.stop());

    return computer;
  };

  return {
    root,
    adapter,
    computer: startImage('computer-new'),
    startImage,
    lost,
    hold,
    marker,
    woken,
    slept,
    waking,
    listing,
    creating,
    heldExecReached: reached.promise,
    events,
    clock,
    seed: { desktopDisk: (input: DesktopDiskSeed) => seedDesktopDisk({ adapter, root }, input) },
  };
}

test('it answers ready once the old desktop disk is copied into the new sandbox', async () => {
  const ctx = await setupTest();

  await ctx.seed.desktopDisk({
    image: 'computer-old',
    files: { '/home/stub/files/note.txt': 'x' },
  });

  const gate = await ctx.computer.settleMove();

  expect(gate).toBe('ready');
});

test('it destroys the old desktop once its disk is copied', async () => {
  const ctx = await setupTest();

  const old = await ctx.seed.desktopDisk({
    image: 'computer-old',
    files: { '/home/stub/files/note.txt': 'x' },
  });

  await ctx.computer.settleMove();

  expect(ctx.adapter.destroyed).toStrictEqual([old.id]);
});

test('it copies the files and the profile of the old desktop into the new sandbox', async () => {
  const ctx = await setupTest();

  await ctx.seed.desktopDisk({
    image: 'computer-old',
    files: {
      '/home/stub/files/note.txt': 'tide times',
      '/home/stub/profile/Default/Cookies': 'cookie-bytes',
    },
  });

  await ctx.computer.settleMove();

  const created = ctx.adapter.created.at(-1);

  invariant(created);

  const disk = await readDiskFiles(ctx.root, created.id);

  expect(disk).toIncludeSameMembers([
    ['/home/stub/files/note.txt', 'tide times'],
    ['/home/stub/profile/Default/Cookies', 'cookie-bytes'],
  ]);
});

test('it marks the new disk as used so the guest reports no new disk', async () => {
  const ctx = await setupTest();

  await ctx.seed.desktopDisk({
    image: 'computer-old',
    files: { '/home/stub/files/note.txt': 'tide times' },
  });

  await ctx.computer.settleMove();

  const created = ctx.adapter.created.at(-1);

  invariant(created);

  expect(ctx.adapter.files.get(created.id)?.has('/home/stub/.nixie-disk-used')).toBe(true);
});

test('it answers moving when a copy fails its check', async () => {
  const ctx = await setupTest();

  await ctx.seed.desktopDisk({
    image: 'computer-old',
    files: { '/home/stub/files/note.txt': 'tide times' },
  });

  ctx.lost.path = 'home/stub/files/note.txt';

  const gate = await ctx.computer.settleMove();

  expect(gate).toBe('moving');
});

test('it keeps only the old desktop when a copy fails its check', async () => {
  const ctx = await setupTest();

  const old = await ctx.seed.desktopDisk({
    image: 'computer-old',
    files: { '/home/stub/files/note.txt': 'tide times' },
  });

  ctx.lost.path = 'home/stub/files/note.txt';

  await ctx.computer.settleMove();

  const survivors = await ctx.adapter.list(computerOwner);

  expect(survivors.map((sandbox) => sandbox.id)).toStrictEqual([old.id]);
});

test('it answers ready on the next call after a failed copy', async () => {
  const ctx = await setupTest();

  await ctx.seed.desktopDisk({
    image: 'computer-old',
    files: { '/home/stub/files/note.txt': 'tide times' },
  });

  ctx.lost.path = 'home/stub/files/note.txt';

  await ctx.computer.settleMove();

  ctx.lost.path = null;

  const gate = await ctx.computer.settleMove();

  expect(gate).toBe('ready');
});

test('it copies the files into the new sandbox on the next call after a failed copy', async () => {
  const ctx = await setupTest();

  await ctx.seed.desktopDisk({
    image: 'computer-old',
    files: { '/home/stub/files/note.txt': 'tide times' },
  });

  ctx.lost.path = 'home/stub/files/note.txt';

  await ctx.computer.settleMove();

  ctx.lost.path = null;

  await ctx.computer.settleMove();

  const created = ctx.adapter.created.at(-1);

  invariant(created);

  const disk = await readDiskFiles(ctx.root, created.id);

  expect(disk).toStrictEqual([['/home/stub/files/note.txt', 'tide times']]);
});

test('it keeps the good disk when a newer release follows a failed copy that left a half copy', async () => {
  const ctx = await setupTest();

  await ctx.seed.desktopDisk({
    image: 'computer-old',
    files: { '/home/stub/files/note.txt': 'tide times' },
  });

  ctx.lost.path = 'home/stub/files/note.txt';

  ctx.adapter.failNextDestroy('impd is down');

  await ctx.computer.settleMove();

  ctx.lost.path = null;

  await ctx.startImage('computer-newer').settleMove();

  const survivors = await ctx.adapter.list(computerOwner);

  const [survivor] = survivors;

  invariant(survivor);

  const disk = await readDiskFiles(ctx.root, survivor.id);

  expect(disk).toStrictEqual([['/home/stub/files/note.txt', 'tide times']]);
});

test('it copies into a fresh sandbox and removes the half copy that a failed copy left behind', async () => {
  const ctx = await setupTest();

  const old = await ctx.seed.desktopDisk({
    image: 'computer-old',
    files: { '/home/stub/files/note.txt': 'tide times' },
  });

  ctx.lost.path = 'home/stub/files/note.txt';

  ctx.adapter.failNextDestroy('impd is down');

  await ctx.computer.settleMove();

  ctx.lost.path = null;

  await ctx.computer.settleMove();

  const survivors = await ctx.adapter.list(computerOwner);

  const [, halfCopy, fresh] = ctx.adapter.created;

  invariant(halfCopy && fresh);

  const disks = await Promise.all(
    survivors.map(async (sandbox) => ({
      id: sandbox.id,
      files: await readDiskFiles(ctx.root, sandbox.id),
    })),
  );

  expect(disks).toStrictEqual([
    { id: fresh.id, files: [['/home/stub/files/note.txt', 'tide times']] },
  ]);

  expect(fresh.id).not.toBeOneOf([old.id, halfCopy.id]);
});

test('it moves the good disk to a newer release after a failed copy over a replacement that once passed', async () => {
  const ctx = await setupTest();

  await ctx.seed.desktopDisk({
    image: 'computer-old',
    files: { '/home/stub/files/note.txt': 'tide times' },
  });

  ctx.adapter.failNextDestroy('impd is down');

  await ctx.computer.settleMove();

  ctx.lost.path = 'home/stub/files/note.txt';

  await ctx.computer.settleMove();

  ctx.lost.path = null;

  const gate = await ctx.startImage('computer-newer').settleMove();
  const survivors = await ctx.adapter.list(computerOwner);

  const disks = await Promise.all(
    survivors.map(async (sandbox) => ({
      image: sandbox.spec.image,
      files: await readDiskFiles(ctx.root, sandbox.id),
    })),
  );

  expect(gate).toBe('ready');

  expect(disks).toStrictEqual([
    { image: 'computer-newer', files: [['/home/stub/files/note.txt', 'tide times']] },
  ]);
});

test('it moves the good disk to a newer release after a failed read left an empty replacement', async () => {
  const ctx = await setupTest();

  await ctx.seed.desktopDisk({
    image: 'computer-old',
    files: { '/home/stub/files/note.txt': 'tide times' },
  });

  ctx.adapter.failNextFileList('impd is down');
  ctx.adapter.failNextDestroy('impd is down');

  await ctx.computer.settleMove();

  const gate = await ctx.startImage('computer-newer').settleMove();
  const survivors = await ctx.adapter.list(computerOwner);

  const disks = await Promise.all(
    survivors.map(async (sandbox) => ({
      image: sandbox.spec.image,
      files: await readDiskFiles(ctx.root, sandbox.id),
    })),
  );

  expect(gate).toBe('ready');

  expect(disks).toStrictEqual([
    { image: 'computer-newer', files: [['/home/stub/files/note.txt', 'tide times']] },
  ]);
});

test('it replaces a lone desktop of the current image whose copy never finished', async () => {
  const ctx = await setupTest();

  const unfinished = await ctx.seed.desktopDisk({
    image: 'computer-new',
    files: { '/home/stub/files/note.txt': 'tide ti' },
  });

  await writeCopyState(unfinished, {}, 'started');

  const gate = await ctx.computer.settleMove();
  const survivors = await ctx.adapter.list(computerOwner);

  const created = ctx.adapter.created.at(-1);

  invariant(created);

  const marks = await Promise.all(
    survivors.map(async (sandbox) => ({
      id: sandbox.id,
      isIncomplete: await probeCopyIncomplete(sandbox, {}),
    })),
  );

  expect(gate).toBe('ready');
  expect(marks).toStrictEqual([{ id: created.id, isIncomplete: false }]);
  expect(created.id).not.toBe(unfinished.id);
});

test('it replaces a lone unfinished desktop on the call after its destroy failed', async () => {
  const ctx = await setupTest();

  const unfinished = await ctx.seed.desktopDisk({
    image: 'computer-new',
    files: { '/home/stub/files/note.txt': 'tide ti' },
  });

  await writeCopyState(unfinished, {}, 'started');

  ctx.adapter.failNextDestroy('impd is down');

  await ctx.computer.settleMove();

  const gate = await ctx.computer.settleMove();
  const survivors = await ctx.adapter.list(computerOwner);

  const created = ctx.adapter.created.at(-1);

  invariant(created);

  const marks = await Promise.all(
    survivors.map(async (sandbox) => ({
      id: sandbox.id,
      isIncomplete: await probeCopyIncomplete(sandbox, {}),
    })),
  );

  expect(gate).toBe('ready');
  expect(marks).toStrictEqual([{ id: created.id, isIncomplete: false }]);
  expect(created.id).not.toBe(unfinished.id);
});

test('it replaces 2 desktops of the current image whose copies never finished', async () => {
  const ctx = await setupTest();

  const first = await ctx.seed.desktopDisk({
    image: 'computer-new',
    files: { '/home/stub/files/note.txt': 'tide ti' },
  });

  const second = await ctx.seed.desktopDisk({ image: 'computer-new', files: {} });

  await writeCopyState(first, {}, 'started');
  await writeCopyState(second, {}, 'started');

  const gate = await ctx.computer.settleMove();
  const survivors = await ctx.adapter.list(computerOwner);

  const created = ctx.adapter.created.at(-1);

  invariant(created);

  const marks = await Promise.all(
    survivors.map(async (sandbox) => ({
      id: sandbox.id,
      isIncomplete: await probeCopyIncomplete(sandbox, {}),
    })),
  );

  expect(gate).toBe('ready');
  expect(marks).toStrictEqual([{ id: created.id, isIncomplete: false }]);
});

test('it moves the disk in the background when the old sandbox is one to replace', async () => {
  const ctx = await setupTest();

  const old = await ctx.seed.desktopDisk({
    image: 'computer-old',
    files: { '/home/stub/files/note.txt': 'tide times' },
  });

  await ctx.computer.startMove();

  expect(ctx.adapter.destroyed).toStrictEqual([old.id]);
});

test('it logs the start of a move, and its end with the files, bytes and time it took', async () => {
  const ctx = await setupTest();

  await ctx.seed.desktopDisk({
    image: 'computer-old',
    files: { '/home/stub/files/note.txt': 'tide times', '/home/stub/profile/Default/Cookies': 'c' },
  });

  await ctx.computer.settleMove();

  expect(ctx.events).toStrictEqual([
    { event: 'computer.move_started', fields: { sandboxes: 1 } },
    { event: 'computer.move_finished', fields: { files: 2, bytes: 11, durationMs: 0 } },
  ]);
});

test('it creates no sandbox in the background when the deployment has none', async () => {
  const ctx = await setupTest();

  await ctx.computer.startMove();

  expect(ctx.adapter.created).toStrictEqual([]);
});

test('it leaves a current sandbox asleep and untouched in the background', async () => {
  const ctx = await setupTest();

  await ctx.seed.desktopDisk({ image: 'computer-new', files: {} });
  await ctx.computer.startMove();

  expect([ctx.adapter.created.length, ctx.woken]).toStrictEqual([1, []]);
});

test('it answers moving to a call that waits out its turn behind a move', async () => {
  const ctx = await setupTest();

  await ctx.seed.desktopDisk({
    image: 'computer-old',
    files: { '/home/stub/files/note.txt': 'tide times' },
  });

  ctx.hold.isHeld = true;

  ignoreRejection(ctx.computer.startMove(), 'the test holds the move open');

  await ctx.heldExecReached;

  const gate = ctx.computer.settleMove();

  ctx.clock.advance(60_000);

  const answer = await gate;

  expect(answer).toBe('moving');
});

test('it closes a watch as moving while a move runs, without waiting for it', async () => {
  const ctx = await setupTest();

  await ctx.seed.desktopDisk({
    image: 'computer-old',
    files: { '/home/stub/files/note.txt': 'tide times' },
  });

  const closed = Promise.withResolvers<string | undefined>();

  ctx.hold.isHeld = true;

  ignoreRejection(ctx.computer.startMove(), 'the test holds the move open');

  await ctx.heldExecReached;

  ctx.computer.watch({ send: () => {}, close: closed.resolve }, 'laptop');

  const answer = await closed.promise;

  expect(answer).toBe('moving');
});

test('it starts the move that a watch finds is needed, and closes the watch as moving', async () => {
  const ctx = await setupTest();

  const old = await ctx.seed.desktopDisk({
    image: 'computer-old',
    files: { '/home/stub/files/note.txt': 'tide times' },
  });

  const closed = Promise.withResolvers<string | undefined>();

  ctx.computer.watch({ send: () => {}, close: closed.resolve }, 'laptop');

  const answer = await closed.promise;

  expect(answer).toBe('moving');

  await waitFor(() => {
    expect(ctx.adapter.destroyed).toStrictEqual([old.id]);
  });
});

test('it closes a watch as moving when the disks of an earlier release are still to copy', async () => {
  const ctx = await setupTest();

  await ctx.adapter.create(
    buildSandboxSpec({
      kind: 'computer',
      image: 'browser-image',
      owner: legacyComputerOwners.browser,
      limits: sandboxSizes.computer,
    }),
  );

  const closed = Promise.withResolvers<string | undefined>();

  ctx.computer.watch({ send: () => {}, close: closed.resolve }, 'laptop');

  const answer = await closed.promise;

  expect(answer).toBe('moving');
});

test('it stops during a move without waiting for it, and keeps the old disk', async () => {
  const ctx = await setupTest();

  const old = await ctx.seed.desktopDisk({
    image: 'computer-old',
    files: { '/home/stub/files/note.txt': 'tide times' },
  });

  ctx.hold.isHeld = true;

  ignoreRejection(ctx.computer.startMove(), 'the test holds the move open');

  await ctx.heldExecReached;

  await ctx.computer.stop();

  await waitFor(() => {
    expect(ctx.events.map((entry) => entry.event)).toContain('computer.copy_failed');
  });

  expect(ctx.adapter.destroyed).toStrictEqual([]);

  const disk = await readDiskFiles(ctx.root, old.id);

  expect(disk).toStrictEqual([['/home/stub/files/note.txt', 'tide times']]);
});

test('it copies from the old disk again after a restart in the middle of a move', async () => {
  const ctx = await setupTest();

  await ctx.seed.desktopDisk({
    image: 'computer-old',
    files: { '/home/stub/files/note.txt': 'tide times' },
  });

  ctx.hold.isHeld = true;

  ignoreRejection(ctx.computer.startMove(), 'the test holds the move open');

  await ctx.heldExecReached;

  await ctx.computer.stop();

  ctx.hold.isHeld = false;

  const gate = await ctx.startImage('computer-new').settleMove();
  const survivors = await ctx.adapter.list(computerOwner);

  const [survivor] = survivors;

  invariant(survivor);

  const disk = await readDiskFiles(ctx.root, survivor.id);

  expect([gate, survivors.length, disk]).toStrictEqual([
    'ready',
    1,
    [['/home/stub/files/note.txt', 'tide times']],
  ]);
});

test.each([
  {
    order: 'after the old desktop',
    disks: [
      { image: 'computer-old', files: { '/home/stub/files/note.txt': 'tide times' } },
      { image: 'computer-new', files: {} },
    ],
  },
  {
    order: 'before the old desktop',
    disks: [
      { image: 'computer-new', files: {} },
      { image: 'computer-old', files: { '/home/stub/files/note.txt': 'tide times' } },
    ],
  },
])('it keeps the old files when an empty disk with no copy state is listed $order', async (row) => {
  const ctx = await setupTest();

  for (const disk of row.disks) {
    await ctx.seed.desktopDisk(disk);
  }

  await ctx.computer.settleMove();

  const created = ctx.adapter.created.at(-1);

  invariant(created);

  const disk = await readDiskFiles(ctx.root, created.id);

  expect(disk).toStrictEqual([['/home/stub/files/note.txt', 'tide times']]);
});

test('it keeps the old disk when it stops while the finished copy state is written', async () => {
  const ctx = await setupTest();

  await ctx.seed.desktopDisk({
    image: 'computer-old',
    files: { '/home/stub/files/note.txt': 'tide times' },
  });

  ctx.marker.heldState = 'finished';

  const gate = ctx.computer.settleMove();

  await ctx.marker.reached.promise;

  await ctx.computer.stop();

  ctx.marker.released.resolve();

  await gate;

  expect(ctx.adapter.destroyed).toStrictEqual([]);
});

test('it logs the start of a move before it prepares the new disk, and times the whole move', async () => {
  const ctx = await setupTest();

  await ctx.seed.desktopDisk({
    image: 'computer-old',
    files: { '/home/stub/files/note.txt': 'tide times' },
  });

  ctx.marker.heldState = 'started';

  const gate = ctx.computer.settleMove();

  await ctx.marker.reached.promise;

  const early = ctx.events.map((entry) => entry.event);

  ctx.clock.advance(5000);
  ctx.marker.released.resolve();

  await gate;

  expect([early, ctx.events.at(-1)]).toStrictEqual([
    ['computer.move_started'],
    { event: 'computer.move_finished', fields: { files: 1, bytes: 10, durationMs: 5000 } },
  ]);
});

test('it closes a watch as moving when its lone disk has a copy that never finished', async () => {
  const ctx = await setupTest();
  const half = await ctx.seed.desktopDisk({ image: 'computer-new', files: {} });

  await writeCopyState(half, {}, 'started');

  const closed = Promise.withResolvers<string | undefined>();

  ctx.marker.heldState = 'started';

  ctx.computer.watch({ send: () => {}, close: closed.resolve }, 'laptop');

  const answer = await closed.promise;

  ctx.marker.released.resolve();

  expect(answer).toBe('moving');
});

test('it ends a move only once a sandbox it is creating exists, so a sweep after it leaves none', async () => {
  const ctx = await setupTest();

  await ctx.seed.desktopDisk({
    image: 'computer-old',
    files: { '/home/stub/files/note.txt': 'tide times' },
  });

  ctx.creating.isHeld = true;

  const move = ctx.computer.startMove();

  await ctx.creating.reached.promise;

  const ended = ctx.computer.endMove();

  ctx.creating.released.resolve();

  await ended;

  for (const sandbox of await ctx.adapter.list(computerOwner)) {
    await sandbox.destroy();
  }

  await move;

  const left = await ctx.adapter.list(computerOwner);

  expect(left).toStrictEqual([]);
});

test('it wakes no disk for a watch that ended before its turn', async () => {
  const ctx = await setupTest();

  await ctx.seed.desktopDisk({ image: 'computer-new', files: {} });

  ctx.listing.isHeld = true;

  const watch = ctx.computer.watch({ send: () => {}, close: () => {} }, 'laptop');

  watch.end();
  ctx.listing.released.resolve();

  await ctx.computer.reset();

  expect(ctx.woken).toStrictEqual([]);
});

test('it puts the disk back to sleep when the watch that woke it ends during the wake', async () => {
  const ctx = await setupTest();
  const disk = await ctx.seed.desktopDisk({ image: 'computer-new', files: {} });

  ctx.waking.isHeld = true;

  const watch = ctx.computer.watch({ send: () => {}, close: () => {} }, 'laptop');

  await ctx.waking.reached.promise;

  watch.end();
  ctx.waking.released.resolve();

  await waitFor(() => {
    ctx.clock.advance(30 * 60 * 1000);

    expect(ctx.slept).toStrictEqual([disk.id]);
  });
});

test('it closes a watch as failed, not as moving, just after a move failed', async () => {
  const ctx = await setupTest();

  await ctx.seed.desktopDisk({
    image: 'computer-old',
    files: { '/home/stub/files/note.txt': 'tide times' },
  });

  ctx.lost.path = 'home/stub/files/note.txt';

  await ctx.computer.startMove();

  const closed = Promise.withResolvers<string | undefined>();

  ctx.computer.watch({ send: () => {}, close: closed.resolve }, 'laptop');

  const answer = await closed.promise;

  expect(answer).toBeUndefined();
});

test('it starts the move again for a watch a minute after a move failed', async () => {
  const ctx = await setupTest();

  await ctx.seed.desktopDisk({
    image: 'computer-old',
    files: { '/home/stub/files/note.txt': 'tide times' },
  });

  ctx.lost.path = 'home/stub/files/note.txt';

  await ctx.computer.startMove();

  ctx.clock.advance(60_000);

  const closed = Promise.withResolvers<string | undefined>();

  ctx.computer.watch({ send: () => {}, close: closed.resolve }, 'laptop');

  const answer = await closed.promise;

  expect(answer).toBe('moving');
});
