import { expect, test } from 'bun:test';
import { defineFeature } from '@heynixie/kernel';
import type { LogFields } from '@heynixie/kernel';
import { startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import type { Guest } from '@heynixie/sandbox';
import { SANDBOX_KINDS } from '../../constants.ts';
import { sandboxes } from '../../sandboxes.ts';
import { createFakeProxies, createFakeRuntime } from '../../test-utils/index.ts';
import type { RuntimeMoment } from '../../test-utils/index.ts';
import type { SandboxFailure } from '../../types.ts';

// A host whose one feature keeps a desk, with its worker loops running on the manual clock.
async function setupTest() {
  const fake = createFakeRuntime();
  const failures: SandboxFailure[] = [];
  const lines: LogFields[] = [];

  // What the desk's carry-over does; a test may swap in one of its own.
  const plan: {
    image: string;
    network: 'none' | 'public';
    carryOver: (from: Guest, to: Guest) => Promise<void>;
  } = {
    image: 'desk:1',
    network: 'none',
    carryOver: async (from, to) => {
      const files = await from.copyOut(['notes']);

      await to.copyIn(files);
    },
  };

  const createParts = () => {
    const desk = sandboxes.persistent({
      name: 'desk',
      image: plan.image,
      limits: { vcpus: 1, memoryMiB: 512, diskMiB: 4096 },
      network: plan.network,
      carryOver: (from, to) => plan.carryOver(from, to),
    });

    const kit = defineFeature<object>()({
      name: 'study',
      subjects: {},
      migrations: [],
      uses: { desk },
    });

    return {
      desk,
      feature: kit.feature({ operations: {} }),
      service: sandboxes.create({
        runtime: fake.runtime,
        guestProxies: createFakeProxies().guestProxies,
        scan: () => null,
        onFailure: (failure) => {
          failures.push(failure);
        },
      }),
    };
  };

  const current = { parts: createParts() };

  const first = await startTestHost({
    features: [current.parts.feature],
    services: [current.parts.service],
    workers: 'running',
    log: (event, fields) => {
      lines.push({ event, ...fields });
    },
  });

  const running = { host: first };

  return {
    fake,
    failures,
    lines,
    plan,
    clock: first.clock,
    getDesk: () => current.parts.desk,
    readText: async (guest: Guest) => {
      const [file] = await guest.copyOut(['notes']);

      return new TextDecoder().decode(file?.content);
    },

    // Leaves a sandbox asleep on the first image, with notes in it.
    writeNotes: async (text: string) => {
      const box = await current.parts.desk.open('main');

      await box.copyIn([{ path: 'notes', content: new TextEncoder().encode(text) }]);
      await box.close();
    },
    restartOn: async (image: string) => {
      plan.image = image;
      current.parts = createParts();

      running.host = await running.host.restart([current.parts.feature], [current.parts.service]);

      await waitForQuiet();
    },
    stop: () => running.host.host.stop({ graceMs: 30_000 }),
    pause: () => running.host.capability().act('kernel.pause', {}),
    resume: () => running.host.capability().act('kernel.resume', {}),
    remove: () =>
      running.host.write(current.parts.feature, (tx) =>
        current.parts.desk.remove(tx.wired, 'main'),
      ),

    // Keeps the runtime from answering at that moment until released.
    holdRuntimeAt: (held: RuntimeMoment) => {
      const gate = Promise.withResolvers<void>();

      fake.at = (moment) => (moment === held ? gate.promise : Promise.resolve());

      return { release: gate.resolve };
    },
    countBegan: async () => {
      const payloads = await running.host.readKindPayloads(SANDBOX_KINDS.began);

      return payloads.length;
    },
    listHeld: () =>
      [...fake.held.values()].map(
        (sandbox) => `${sandbox.spec.image} ${sandbox.isAwake ? 'awake' : 'asleep'}`,
      ),
  };
}

test('it gives neither sandbox a way to the web while their files move', async () => {
  const ctx = await setupTest();

  await ctx.writeNotes('water the ferns');

  const ways: unknown[] = [];

  ctx.plan.network = 'public';

  ctx.plan.carryOver = () => {
    ways.push(...[...ctx.fake.held.values()].map((box) => [box.isAwake, box.forwards]));

    return Promise.resolve();
  };

  await ctx.restartOn('desk:2');

  expect(ways).toStrictEqual([
    [true, []],
    [true, []],
  ]);
});

test('it moves the files to a new image with nobody opening the sandbox, and writes when it starts and ends', async () => {
  const ctx = await setupTest();

  await ctx.writeNotes('water the ferns');

  ctx.plan.carryOver = async (from, to) => {
    const files = await from.copyOut(['notes']);

    ctx.clock.advance(3000);

    await to.copyIn(files);
  };

  await ctx.restartOn('desk:2');

  const held = ctx.listHeld();

  const box = await ctx.getDesk().open('main');
  const text = await ctx.readText(box);

  expect({
    held,
    text,
    lines: ctx.lines.map((line) => [line['event'], line['durationMs']]),
  }).toStrictEqual({
    held: ['desk:2 asleep'],
    text: 'water the ferns',
    lines: [
      ['sandboxes.carry_over_started', undefined],
      ['sandboxes.carry_over_finished', 3000],
    ],
  });
});

test('it makes no sandbox for a key that has none, and never wakes one of the current image', async () => {
  const ctx = await setupTest();

  await ctx.restartOn('desk:2');

  const beganWithNone = await ctx.countBegan();

  await ctx.writeNotes('water the ferns');

  const steps: string[] = [];

  ctx.fake.at = (moment) => {
    steps.push(moment);

    return Promise.resolve();
  };

  await ctx.restartOn('desk:2');

  expect({ beganWithNone, steps, held: ctx.listHeld() }).toStrictEqual({
    beganWithNone: 0,

    // The first clean-up puts each to sleep, because a crash can leave one awake.
    steps: ['sleep'],
    held: ['desk:2 asleep'],
  });
});

test('it moves nothing while the host has not taken the new image, and opens the old sandbox at once', async () => {
  const ctx = await setupTest();

  await ctx.writeNotes('water the ferns');

  ctx.fake.refusedImages.add('desk:2');

  await ctx.restartOn('desk:2');

  const box = await ctx.getDesk().open('main');
  const text = await ctx.readText(box);

  await box.close();

  const refused = ctx.listHeld();

  ctx.fake.refusedImages.clear();
  ctx.clock.advance(60_000);

  await waitForQuiet();

  // The next look at the sandboxes that wait for an image.
  ctx.clock.advance(5000);

  await waitForQuiet();

  expect({ text, refused, taken: ctx.listHeld() }).toStrictEqual({
    text: 'water the ferns',
    refused: ['desk:1 asleep'],
    taken: ['desk:2 asleep'],
  });
});

test('it shares the old sandbox while somebody has it open, and moves the files once both closed it', async () => {
  const ctx = await setupTest();

  await ctx.writeNotes('water the ferns');

  // The move waits for the image, so the first open comes before it.
  ctx.fake.refusedImages.add('desk:2');

  await ctx.restartOn('desk:2');

  const one = await ctx.getDesk().open('main');

  ctx.fake.refusedImages.clear();
  ctx.clock.advance(65_000);

  await waitForQuiet();

  const two = await ctx.getDesk().open('main');

  await waitForQuiet();

  const shared = { isSame: one.sandboxID === two.sandboxID, held: ctx.listHeld() };

  await one.close();

  await waitForQuiet();

  const oneLeft = ctx.listHeld();

  await two.close();

  await waitForQuiet();

  expect({ shared, oneLeft, after: ctx.listHeld() }).toStrictEqual({
    shared: { isSame: true, held: ['desk:1 awake'] },
    oneLeft: ['desk:1 awake'],
    after: ['desk:2 asleep'],
  });
});

test('it has an open wait for a move under way, and answers null at once to one that refuses', async () => {
  const ctx = await setupTest();

  await ctx.writeNotes('water the ferns');

  const copy = Promise.withResolvers<void>();

  ctx.plan.carryOver = async (from, to) => {
    const files = await from.copyOut(['notes']);

    await copy.promise;

    await to.copyIn(files);
  };

  await ctx.restartOn('desk:2');

  const waiting = ctx.getDesk().open('main');

  const refused = await ctx.getDesk().open('main', { whenMoving: 'refuse' });

  const heldWhileMoving = ctx.listHeld();

  copy.resolve();

  const box = await waiting;
  const text = await ctx.readText(box);

  expect({ refused, heldWhileMoving, text, held: ctx.listHeld() }).toStrictEqual({
    refused: null,
    heldWhileMoving: ['desk:1 awake', 'desk:2 awake'],
    text: 'water the ferns',
    held: ['desk:2 awake'],
  });
});

test('it opens the old sandbox for an open that waited for a move that failed', async () => {
  const ctx = await setupTest();

  await ctx.writeNotes('water the ferns');

  const copy = Promise.withResolvers<void>();

  ctx.plan.carryOver = () => copy.promise;

  await ctx.restartOn('desk:2');

  const waiting = ctx.getDesk().open('main');

  copy.reject(new Error('the new disk lacks a file of the old one'));

  const box = await waiting;
  const text = await ctx.readText(box);

  expect({ text, held: ctx.listHeld(), failures: ctx.failures }).toStrictEqual({
    text: 'water the ferns',
    held: ['desk:1 awake'],
    failures: [
      {
        sandboxID: box.sandboxID,
        kind: 'study.desk',
        doing: 'carry-over',
        error: new Error('the new disk lacks a file of the old one'),
      },
    ],
  });
});

test('it finishes a copy of many short commands that takes longer than 120 s', async () => {
  const ctx = await setupTest();

  await ctx.writeNotes('water the ferns');

  ctx.plan.carryOver = async (from, to) => {
    for (let step = 0; step < 5; step += 1) {
      const files = await from.copyOut(['notes']);

      ctx.clock.advance(100_000);

      await to.copyIn(files);
    }
  };

  await ctx.restartOn('desk:2');

  expect({ held: ctx.listHeld(), failures: ctx.failures }).toStrictEqual({
    held: ['desk:2 asleep'],
    failures: [],
  });
});

test('it leaves no sandbox for a key given up while the new one is still being made', async () => {
  const ctx = await setupTest();

  await ctx.writeNotes('water the ferns');

  const making = ctx.holdRuntimeAt('created');

  await ctx.restartOn('desk:2');

  const whileMaking = ctx.listHeld();

  await ctx.remove();

  await waitForQuiet();

  making.release();

  await waitForQuiet();

  expect({ whileMaking, after: ctx.listHeld(), failures: ctx.failures }).toStrictEqual({
    whileMaking: ['desk:1 awake', 'desk:2 awake'],
    after: [],
    failures: [],
  });
});

test('it ends the running command of a move whose key is given up, refuses the next, and destroys both', async () => {
  const ctx = await setupTest();

  await ctx.writeNotes('water the ferns');

  const steps: string[] = [];
  const running: { stop: AbortSignal | undefined } = { stop: undefined };

  ctx.fake.exec = (_command, _files, signal) => {
    running.stop = signal;

    return new Promise(() => {});
  };

  ctx.plan.carryOver = async (from, to) => {
    const [first] = await Promise.allSettled([from.exec({ argv: ['tar'] })]);
    const [next] = await Promise.allSettled([to.copyIn([])]);

    steps.push(first.status, next.status);
  };

  await ctx.restartOn('desk:2');
  await ctx.remove();

  await waitForQuiet();

  expect({ steps, isStopped: running.stop?.aborted, held: ctx.listHeld() }).toStrictEqual({
    steps: ['rejected', 'rejected'],
    isStopped: true,
    held: [],
  });
});

test('it destroys both sandboxes of a key given up 120 s on when the copy never settles, and opens a new one meanwhile', async () => {
  const ctx = await setupTest();

  await ctx.writeNotes('water the ferns');

  ctx.plan.carryOver = () => new Promise(() => {});

  await ctx.restartOn('desk:2');
  await ctx.remove();

  await waitForQuiet();

  const box = await ctx.getDesk().open('main');

  const meanwhile = ctx.listHeld();

  ctx.clock.advance(120_000);

  await waitForQuiet();

  expect({ isNew: box.isNew, meanwhile, after: ctx.listHeld() }).toStrictEqual({
    isNew: true,
    meanwhile: ['desk:1 awake', 'desk:2 awake', 'desk:2 awake'],
    after: ['desk:2 awake'],
  });
});

test('it stops during a move without waiting for it, and moves the files from the old sandbox at the next start', async () => {
  const ctx = await setupTest();

  await ctx.writeNotes('water the ferns');

  ctx.plan.carryOver = () => new Promise(() => {});

  await ctx.restartOn('desk:2');

  const moving = ctx.listHeld();

  ctx.plan.carryOver = async (from, to) => {
    const files = await from.copyOut(['notes']);

    await to.copyIn(files);
  };

  // The restart stops the host first, and the clock stands still.
  await ctx.restartOn('desk:2');

  const box = await ctx.getDesk().open('main');
  const text = await ctx.readText(box);

  expect({ moving, text, held: ctx.listHeld(), failures: ctx.failures }).toStrictEqual({
    moving: ['desk:1 awake', 'desk:2 awake'],
    text: 'water the ferns',
    held: ['desk:2 awake'],
    failures: [],
  });
});

test('it starts no move while all of nixie is paused', async () => {
  const ctx = await setupTest();

  await ctx.writeNotes('water the ferns');
  await ctx.pause();
  await ctx.restartOn('desk:2');

  const paused = ctx.listHeld();

  await ctx.resume();

  await waitForQuiet();

  expect({ paused, resumed: ctx.listHeld() }).toStrictEqual({
    paused: ['desk:1 asleep'],
    resumed: ['desk:2 asleep'],
  });
});

test('it ends the copy of a key given up during a pause at once', async () => {
  const ctx = await setupTest();

  await ctx.writeNotes('water the ferns');

  const running: { stop: AbortSignal | undefined } = { stop: undefined };

  ctx.fake.exec = (_command, _files, signal) => {
    running.stop = signal;

    return new Promise(() => {});
  };

  ctx.plan.carryOver = async (from) => {
    await from.exec({ argv: ['tar'] });
  };

  await ctx.restartOn('desk:2');
  await ctx.pause();
  await ctx.remove();

  await waitForQuiet();

  expect(running.stop?.aborted).toBeTrue();
});

test('it leaves no sandbox of a key given up when the runtime makes the new one long after', async () => {
  const ctx = await setupTest();

  await ctx.writeNotes('water the ferns');

  const create = ctx.holdRuntimeAt('create');

  await ctx.restartOn('desk:2');
  await ctx.remove();

  await waitForQuiet();

  const atOnce = ctx.listHeld();

  ctx.clock.advance(120_000);

  await waitForQuiet();

  // the runtime makes it after all, and only then says that it failed
  ctx.fake.at = (moment) =>
    moment === 'created' ? Promise.reject(new Error('the reply was lost')) : Promise.resolve();

  create.release();

  await waitForQuiet();

  expect({ atOnce, later: ctx.listHeld() }).toStrictEqual({ atOnce: [], later: [] });
});

test('it asks the runtime for no new sandbox when the key is given up just before', async () => {
  const ctx = await setupTest();

  await ctx.writeNotes('water the ferns');

  const asked: RuntimeMoment[] = [];

  ctx.fake.at = async (moment) => {
    asked.push(moment);

    // Commits while the move notes the sandbox it is about to ask for.
    if (moment === 'open') {
      void ctx.remove();
    }

    await (moment === 'create' ? new Promise(() => {}) : Promise.resolve());
  };

  await ctx.restartOn('desk:2');

  const creates = asked.filter((moment) => moment === 'create');

  expect({ creates, held: ctx.listHeld() }).toStrictEqual({ creates: [], held: [] });
});

test('it never waits for a sleep before it destroys the old sandbox of a key given up', async () => {
  const ctx = await setupTest();

  await ctx.writeNotes('water the ferns');

  ctx.plan.carryOver = () => new Promise(() => {});

  await ctx.restartOn('desk:2');

  ctx.holdRuntimeAt('sleep');

  await ctx.remove();

  await waitForQuiet();

  ctx.clock.advance(120_000);

  await waitForQuiet();

  expect(ctx.listHeld()).toStrictEqual([]);
});

test('it destroys the old sandbox at once when the key is given up while a failed move still tidies up', async () => {
  const ctx = await setupTest();

  await ctx.writeNotes('water the ferns');

  const copy = Promise.withResolvers<void>();

  ctx.plan.carryOver = () => copy.promise;

  await ctx.restartOn('desk:2');

  const sleep = ctx.holdRuntimeAt('sleep');

  copy.reject(new Error('the disk is full'));

  await waitForQuiet();

  await ctx.remove();

  await waitForQuiet();

  const held = ctx.listHeld();

  sleep.release();

  expect(held).toStrictEqual([]);
});

test('it gives the new sandbox to an open that waited, while the old one is still being destroyed', async () => {
  const ctx = await setupTest();

  await ctx.writeNotes('water the ferns');

  const copy = Promise.withResolvers<void>();

  ctx.plan.carryOver = async (from, to) => {
    const files = await from.copyOut(['notes']);

    await copy.promise;

    await to.copyIn(files);
  };

  await ctx.restartOn('desk:2');

  const waiting = ctx.getDesk().open('main');
  const destroy = ctx.holdRuntimeAt('destroy');

  copy.resolve();

  const box = await waiting;
  const text = await ctx.readText(box);

  const held = ctx.listHeld();

  destroy.release();

  expect({ text, held }).toStrictEqual({
    text: 'water the ferns',
    held: ['desk:1 awake', 'desk:2 awake'],
  });
});

test('it moves the files of a sandbox that the first clean-up could not put to sleep', async () => {
  const ctx = await setupTest();
  const box = await ctx.getDesk().open('main');

  await box.copyIn([{ path: 'notes', content: new TextEncoder().encode('water the ferns') }]);

  const failing = { isOn: true };

  ctx.fake.at = (moment) =>
    moment === 'sleep' && failing.isOn
      ? Promise.reject(new Error('the runtime is busy'))
      : Promise.resolve();

  await ctx.restartOn('desk:2');

  const refused = ctx.listHeld();

  failing.isOn = false;

  ctx.clock.advance(10_000);

  await waitForQuiet();

  expect({ refused, later: ctx.listHeld() }).toStrictEqual({
    refused: ['desk:1 awake'],
    later: ['desk:2 asleep'],
  });
});

test('it keeps the files in one sandbox when nixie begins to stop as the copy ends', async () => {
  const ctx = await setupTest();

  await ctx.writeNotes('water the ferns');

  const copy = ctx.plan.carryOver;
  const stopping: { done: Promise<unknown> | null } = { done: null };

  ctx.plan.carryOver = async (from, to) => {
    await copy(from, to);

    stopping.done ??= ctx.stop();
  };

  await ctx.restartOn('desk:2');

  await stopping.done;

  ctx.plan.carryOver = copy;

  await ctx.restartOn('desk:2');

  const box = await ctx.getDesk().open('main');
  const text = await ctx.readText(box);

  expect({ text, held: ctx.listHeld() }).toStrictEqual({
    text: 'water the ferns',
    held: ['desk:2 awake'],
  });
});
