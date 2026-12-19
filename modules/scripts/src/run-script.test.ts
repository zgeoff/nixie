import { expect, test } from 'bun:test';
import { makeReplay } from '@heynixie/replay';
import type { Want } from '@heynixie/replay';
import { runScript } from './run-script.ts';
import type { Heard } from './run-script.ts';
import type { Became } from './types.ts';

interface Plan {
  readonly code: string;
  readonly heard?: readonly Heard[];
  readonly unread?: readonly string[];

  // What an action becomes, and when.
  readonly act: (want: Want) => Promise<Partial<Became>>;
}

async function setupTest() {
  const replayPath = Bun.resolveSync('@heynixie/replay', import.meta.dir);

  const bytes = await Bun.file(Bun.resolveSync('quickjs-wasi/quickjs.wasm', replayPath)).bytes();
  const engine = await WebAssembly.compile(bytes);

  const replay = makeReplay(engine);
  const acted: string[] = [];
  const kept: Heard[] = [];

  return {
    acted,
    kept,
    run: (plan: Plan) => {
      const script = {
        code: plan.code,
        operations: ['beds.read', 'letters.send'],
        atMs: 1_766_000_000_000,
        zone: 'UTC',
      };

      return runScript({
        replay: (history) => replay(script, history),
        heard: plan.heard ?? [],
        unread: new Set(plan.unread),
        act: async (want) => {
          acted.push(`${want.operation}#${String(want.count)} ${want.input}`);

          const became = await plan.act(want);

          return {
            kind: 'done',
            answer: { ok: true, value: null },
            isKept: true,
            sources: [],
            isPrivate: false,
            ...became,
          };
        },
        keepHeard: (heard) => {
          kept.push(...heard);

          return Promise.resolve();
        },
      });
    },
  };
}

test('it goes on in the order the script heard before, whatever comes first this time', async () => {
  const ctx = await setupTest();

  // The first time, the second bed answered first, so the first letter was about it.
  const heard = [2, 1].map((count) => ({
    operation: 'beds.read',
    count,
    kind: 'done',
    answer: null,
  }));

  const ran = await ctx.run({
    code: `
      await Promise.all([1, 2].map(async (bed) => {
        const soil = await nixie.beds.read({ bed });
        await nixie.letters.send({ soil });
      }));
      return 'posted';
    `,
    heard,
    act: (want) => {
      const soil = want.count === 1 ? 'dry' : 'wet';

      return Promise.resolve({ answer: { ok: true, value: soil } });
    },
  });

  expect(ran.end).toStrictEqual({ kind: 'returned', value: 'posted' });

  expect(ctx.acted.filter((line) => line.startsWith('letters'))).toStrictEqual([
    'letters.send#1 {"soil":"wet"}',
    'letters.send#2 {"soil":"dry"}',
  ]);

  // It keeps only what it hears for the first time.
  expect(ctx.kept.map((one) => `${one.operation}#${String(one.count)}`)).toStrictEqual([
    'letters.send#1',
    'letters.send#2',
  ]);
});

test('it runs at most 16 actions side by side', async () => {
  const ctx = await setupTest();

  const now = { running: 0, most: 0 };

  const ran = await ctx.run({
    code: 'return (await Promise.all(Array.from({ length: 50 }, () => nixie.beds.read()))).length',
    act: async () => {
      now.running += 1;
      now.most = Math.max(now.most, now.running);

      await Promise.resolve();
      await Promise.resolve();

      now.running -= 1;

      return {};
    },
  });

  expect(ran.end).toStrictEqual({ kind: 'returned', value: 50 });
  expect(now.most).toBe(16);
});

test('it ends a script that returned while something it never waited for still waits', async () => {
  const ctx = await setupTest();

  const ran = await ctx.run({
    code: "nixie.letters.send({ soil: 'dry' }); return 'asked';",
    act: () => Promise.resolve({ kind: 'waits for the user', answer: null }),
  });

  expect(ran.end).toStrictEqual({ kind: 'returned', value: 'asked' });

  expect(ran.report).toStrictEqual([
    { operation: 'letters.send', became: 'waits for the user', times: 1 },
  ]);
});

test('it stops, and no catch gets past it, when the kernel knows a use with other input', async () => {
  const ctx = await setupTest();

  const ran = await ctx.run({
    code: "await nixie.beds.read().catch(() => null); return nixie.letters.send({ soil: 'dry' })",
    act: () =>
      Promise.resolve({ kind: 'diverged', answer: { ok: false, kind: 'diverged', reason: '' } }),
  });

  expect(ran.end).toMatchObject({
    kind: 'stopped',
    reason: expect.stringContaining('another path'),
  });

  expect(ctx.acted).toHaveLength(1);
});

test('it stops before an action whose instructions the model has not read', async () => {
  const ctx = await setupTest();

  const ran = await ctx.run({
    code: "await nixie.beds.read(); return nixie.letters.send({ soil: 'dry' })",
    unread: ['letters.send'],
    act: () => Promise.resolve({}),
  });

  expect(ran.end).toStrictEqual({
    kind: 'stopped',
    reason: expect.stringContaining("letters.send has instructions you haven't read"),
  });

  expect(ctx.acted).toStrictEqual(['beds.read#1 {}']);
});

test('it stops when the script no longer asks for what it heard before', async () => {
  const ctx = await setupTest();

  const ran = await ctx.run({
    code: 'return nixie.beds.read()',
    heard: [{ operation: 'letters.send', count: 1, kind: 'done', answer: null }],
    act: () => Promise.resolve({}),
  });

  expect(ran.end).toStrictEqual({
    kind: 'stopped',
    reason: expect.stringContaining('another path than it took before, at use 1 of letters.send'),
  });
});

test('it passes on what cut an action off, such as a stop of nixie', async () => {
  const ctx = await setupTest();

  const running = ctx.run({
    code: 'return nixie.beds.read().catch(() => null)',
    act: () => Promise.reject(new Error('nixie stops')),
  });

  await expect(running).rejects.toThrow('nixie stops');
});
