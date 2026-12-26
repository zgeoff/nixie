import { expect, test } from 'bun:test';
import { openTestReplay } from './test-utils/open-test-replay.ts';
import type { Heard, JsonValue, Next, Script, Want } from './types.ts';

async function setupTest() {
  const replay = await openTestReplay();

  const run = (code: string, heard: readonly Heard[] = [], over: Partial<Script> = {}) =>
    replay(
      {
        functions: [
          { operation: 'beds.read', area: 'beds', name: 'read' },
          { operation: 'letters.send', area: 'letters', name: 'send' },
          { operation: 'seed-trays.move-out', area: 'trays', name: 'clear' },
        ],
        startedAtMs: 1_766_000_000_000,
        zone: 'Australia/Sydney',
        seed: 'marrow',
        ...over,
        code,
      },
      heard,
      new AbortController().signal,
    );

  return {
    run,
    readCalls: async (code: string, heard: readonly Heard[] = []): Promise<readonly Want[]> => {
      const next = await run(code, heard);

      return next.kind === 'wants' ? next.calls : [];
    },
    buildHeard: (operation: string, count: number, value: JsonValue): Heard => ({
      operation,
      count,
      answer: { ok: true, value },
    }),
    buildReturned: (value: JsonValue): Next => ({
      kind: 'ended',
      end: { kind: 'returned', value },
    }),
  };
}

test('it wants everything that the script asks for at once, each by its operation and count', async () => {
  const ctx = await setupTest();

  const next = await ctx.run(`
    return Promise.all([
      nixie.letters.send({ to: 'robin' }), nixie.beds.read(), nixie.letters.send({ to: 'wren' }),
      nixie.trays.clear({ tray: 2 }),
    ]);
  `);

  expect(next).toStrictEqual({
    kind: 'wants',
    end: null,
    calls: [
      { operation: 'letters.send', count: 1, input: { to: 'robin' } },
      { operation: 'beds.read', count: 1, input: {} },
      { operation: 'letters.send', count: 2, input: { to: 'wren' } },
      { operation: 'seed-trays.move-out', count: 1, input: { tray: 2 } },
    ],
  });
});

test('it goes on with what it heard, and gives the same each time', async () => {
  const ctx = await setupTest();

  const code = `
    const bed = await nixie.beds.read({ bed: 1 });
    return [bed.soil, Date.now(), Math.random(), Math.random()];
  `;

  const heard = [ctx.buildHeard('beds.read', 1, { soil: 'dry' })];

  const first = await ctx.run(code, heard);
  const second = await ctx.run(code, heard);

  expect(second).toStrictEqual(first);

  expect(first).toStrictEqual({
    kind: 'ended',
    end: {
      kind: 'returned',
      value: ['dry', 1_766_000_000_000, expect.toBeWithin(0, 1), expect.toBeWithin(0, 1)],
    },
  });
});

test('it gives another seed other random numbers', async () => {
  const ctx = await setupTest();
  const first = await ctx.run('return Math.random()', [], { seed: 'marrow' });
  const second = await ctx.run('return Math.random()', [], { seed: 'squash' });

  expect(second).not.toStrictEqual(first);
});

test('it hears answers in the order given, which decides what the script asks for next', async () => {
  const ctx = await setupTest();

  const code = `
    await Promise.all([1, 2].map(async (bed) => {
      const { soil } = await nixie.beds.read({ bed });
      await nixie.letters.send({ soil });
    }));
  `;

  const calls = await ctx.readCalls(code, [
    ctx.buildHeard('beds.read', 2, { soil: 'wet' }),
    ctx.buildHeard('beds.read', 1, { soil: 'dry' }),
  ]);

  expect(calls).toStrictEqual([
    { operation: 'letters.send', count: 1, input: { soil: 'wet' } },
    { operation: 'letters.send', count: 2, input: { soil: 'dry' } },
  ]);
});

test('it goes on when a call it heard is made with other input, and says so when the call is gone', async () => {
  const ctx = await setupTest();

  const heard = [ctx.buildHeard('beds.read', 1, 'dry')];

  const other = await ctx.run('return nixie.beds.read({ bed: 2 })', heard);
  const gone = await ctx.run('return 1', heard);

  expect({ other, gone }).toStrictEqual({
    other: ctx.buildReturned('dry'),
    gone: { kind: 'changed-path', operation: 'beds.read', count: 1 },
  });
});

test('it throws a refused answer at the script, which may catch it', async () => {
  const ctx = await setupTest();

  const next = await ctx.run(
    `
      try { await nixie.beds.read(); }
      catch (error) {
        return [error instanceof Error, error.kind, error.message, error.operation, error.refusal];
      }
    `,
    [
      {
        operation: 'beds.read',
        count: 1,
        answer: { ok: false, kind: 'refused', reason: 'no such bed', refusal: { beds: 3 } },
      },
    ],
  );

  expect(next).toStrictEqual(
    ctx.buildReturned([true, 'refused', 'no such bed', 'beds.read', { beds: 3 }]),
  );
});

test('it names the call in the reason when the script lets its answer throw', async () => {
  const ctx = await setupTest();

  const next = await ctx.run('await nixie.beds.read()', [
    {
      operation: 'beds.read',
      count: 1,
      answer: { ok: false, kind: 'denied', reason: 'a rule says no' },
    },
  ]);

  expect(next).toStrictEqual({
    kind: 'ended',
    end: { kind: 'threw', reason: 'beds.read denied: a rule says no' },
  });
});

test('it gives the script plain JavaScript, its zone, a console that prints nowhere, and nothing else', async () => {
  const ctx = await setupTest();

  const next = await ctx.run(`
    const gone = ['fetch', 'process', 'require', 'setTimeout', 'Bun', 'crypto', 'WebAssembly', 'script', 'nixie'];
    const { at }: { at: string } = { at: new Date().toISOString() };
    console.log(at);
    return [gone.filter((name) => name in globalThis), at, new Date().getHours(), Object.keys(nixie)];
  `);

  expect(next).toStrictEqual(
    ctx.buildReturned([[], '2025-12-17T19:33:20.000Z', 6, ['beds', 'letters', 'trays']]),
  );
});

test('it refuses a module the script imports', async () => {
  const ctx = await setupTest();
  const next = await ctx.run("return import('node:fs')");

  expect(next).toMatchObject({ kind: 'ended', end: { kind: 'threw' } });
});

test.each([
  ['a promise that nothing settles', 'await new Promise(() => {})', { kind: 'stuck' }],
  ['a loop', 'while (true) {}', { kind: 'limit', limit: 'time' }],
  [
    'a loop that catches',
    'for (;;) { try { while (true) {} } catch {} }',
    { kind: 'limit', limit: 'time' },
  ],
  ['a loop of promises', 'for (;;) await null', { kind: 'limit', limit: 'time' }],
  [
    'a hoard',
    "const all = []; for (;;) all.push('x'.repeat(1e6) + all.length)",
    { kind: 'limit', limit: 'memory' },
  ],
  [
    'recursion with no end',
    'const go = (n) => go(n + 1) + 1; return go(0)',
    { kind: 'limit', limit: 'memory' },
  ],
  ['a huge result', "return 'x'.repeat(200_000)", { kind: 'limit', limit: 'result' }],
  [
    'a result that nests too deep',
    'let deep = []; for (let at = 0; at < 1500; at += 1) deep = [deep]; return deep',
    { kind: 'limit', limit: 'nesting' },
  ],
  [
    'an input that nests too deep',
    'let deep = []; for (let at = 0; at < 1500; at += 1) deep = [deep]; await nixie.beds.read(deep)',
    { kind: 'limit', limit: 'nesting' },
  ],
] as const)('it ends %s', async (_name, code, ended) => {
  const ctx = await setupTest();
  const next = await ctx.run(code);

  expect(next).toStrictEqual(ended);
});

test.each([
  ['does not parse', 'const bed = 1;\nconst = 3;', /^SyntaxError: .*line 2/u],
  ['returns what JSON cannot hold', 'return 10n', /BigInt/iu],
  ['returns itself', 'const me = {}; me.me = me; return me', /circular/iu],
  ['throws something with no words', 'throw Object.create(null)', /no words/u],
])('it says what is wrong with a script that %s', async (_name, code, reason) => {
  const ctx = await setupTest();
  const next = await ctx.run(code);

  expect(next).toStrictEqual({
    kind: 'ended',
    end: { kind: 'threw', reason: expect.stringMatching(reason) },
  });
});

test('it still wants what the script asked for and never waited for', async () => {
  const ctx = await setupTest();
  const next = await ctx.run(`nixie.letters.send({ to: 'robin' }); return 'posted';`);

  expect(next).toStrictEqual({
    kind: 'wants',
    calls: [{ operation: 'letters.send', count: 1, input: { to: 'robin' } }],
    end: { kind: 'returned', value: 'posted' },
  });
});

test('it replays nothing once its signal has aborted', async () => {
  const replay = await openTestReplay();

  expect(() =>
    replay(
      { code: 'return 1', functions: [], startedAtMs: 0, zone: 'UTC', seed: '' },
      [],
      AbortSignal.abort(),
    ),
  ).toThrow();
});

test('it keeps nixie out of reach of code that an indirect eval runs', async () => {
  const ctx = await setupTest();
  const next = await ctx.run("return globalThis['eval']('typeof nixie')");

  expect(next).toStrictEqual(ctx.buildReturned('undefined'));
});
