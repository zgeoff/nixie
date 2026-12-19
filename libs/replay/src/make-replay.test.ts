import { expect, test } from 'bun:test';
import { makeReplay } from './make-replay.ts';
import type { Answered, Next, Want } from './types.ts';

async function setupTest() {
  const path = Bun.resolveSync('quickjs-wasi/quickjs.wasm', import.meta.dir);

  const bytes = await Bun.file(path).bytes();
  const engine = await WebAssembly.compile(bytes);

  const replay = makeReplay(engine);

  const script = {
    operations: ['beds.read', 'letters.send', 'seed-trays.move-out'],
    atMs: 1_766_000_000_000,
    zone: 'Australia/Sydney',
  };

  const run = (code: string, history: readonly Answered[] = []) =>
    replay({ ...script, code }, history);

  return {
    run,
    readWants: async (code: string, history: readonly Answered[] = []) => {
      const next = await run(code, history);

      return next.kind === 'wants' ? next.wants : [];
    },
    buildAnswered: (want: Want, value: unknown): Answered => ({
      ...want,
      answer: { ok: true, value },
    }),
    buildReturned: (value: unknown): Next => ({
      kind: 'wants',
      wants: [],
      end: { kind: 'returned', value },
    }),
  };
}

test('it wants everything that the script asks for at once, each by its operation and count', async () => {
  const ctx = await setupTest();

  const next = await ctx.run(`
    return Promise.all([
      nixie.letters.send({ to: 'robin' }), nixie.beds.read(), nixie.letters.send({ to: 'wren' }),
      nixie.seedTrays.moveOut({ tray: 2 }),
    ]);
  `);

  expect(next).toStrictEqual({
    kind: 'wants',
    end: null,
    wants: [
      { operation: 'letters.send', count: 1, input: '{"to":"robin"}' },
      { operation: 'beds.read', count: 1, input: '{}' },
      { operation: 'letters.send', count: 2, input: '{"to":"wren"}' },
      { operation: 'seed-trays.move-out', count: 1, input: '{"tray":2}' },
    ],
  });
});

test('it goes on with the answers it is given, and gives the same for the same history', async () => {
  const ctx = await setupTest();

  const code = `const bed = await nixie.beds.read({ bed: 1 }); return [bed.soil, Date.now(), Math.random()];`;

  const wants = await ctx.readWants(code);

  const history = wants.map((want) => ctx.buildAnswered(want, { soil: 'dry' }));

  const first = await ctx.run(code, history);
  const second = await ctx.run(code, history);

  expect(first).toStrictEqual(second);

  expect(first).toMatchObject({
    end: { kind: 'returned', value: ['dry', 1_766_000_000_000, expect.any(Number)] },
  });
});

test('it hears answers in the order of the history, which decides what comes next', async () => {
  const ctx = await setupTest();

  const code = `
    const beds = [1, 2].map(async (bed) => {
      const { soil } = await nixie.beds.read({ bed });
      await nixie.letters.send({ soil });
    });
    const first = await Promise.race(beds);
    await Promise.all(beds);
    return 'done';
  `;

  const [one, two] = await ctx.readWants(code);

  if (one === undefined || two === undefined) {
    throw new Error('the script asked for too little');
  }

  const late = [ctx.buildAnswered(two, { soil: 'wet' }), ctx.buildAnswered(one, { soil: 'dry' })];

  const wants = await ctx.readWants(code, late);

  expect(wants.map((want) => want.input)).toStrictEqual(['{"soil":"wet"}', '{"soil":"dry"}']);

  const all = [...late, ...wants.map((want) => ctx.buildAnswered(want, null))];

  const next1 = await ctx.run(code, all);

  expect(next1).toStrictEqual(ctx.buildReturned('done'));

  // The same answers in another order would give each letter the other's words.
  const [wet, dry, ...letters] = all;

  const next2 = await ctx.run(
    code,
    [dry, wet, ...letters].filter((answered) => answered !== undefined),
  );

  expect(next2).toStrictEqual({
    kind: 'changed-path',
    operation: 'letters.send',
    count: 1,
  });
});

test('it says where the path changed', async () => {
  const ctx = await setupTest();

  const history = [
    ctx.buildAnswered({ operation: 'beds.read', count: 1, input: '{"bed":1}' }, null),
  ];

  const next3 = await ctx.run('return nixie.beds.read({ bed: 2 })', history);

  expect(next3).toStrictEqual({
    kind: 'changed-path',
    operation: 'beds.read',
    count: 1,
  });

  const next4 = await ctx.run('return 1', history);

  expect(next4).toMatchObject({ kind: 'changed-path' });
});

test('it throws a refused answer at the script, which may catch it', async () => {
  const ctx = await setupTest();

  const code = `try { await nixie.beds.read(); } catch (error) { return [error.kind, error.message]; }`;

  const next = await ctx.run(code, [
    {
      operation: 'beds.read',
      count: 1,
      input: '{}',
      answer: { ok: false, kind: 'denied', reason: 'a rule says no' },
    },
  ]);

  expect(next).toStrictEqual(ctx.buildReturned(['denied', 'beds.read denied: a rule says no']));
});

test('it gives the script plain JavaScript, its zone and nothing else', async () => {
  const ctx = await setupTest();

  const next = await ctx.run(`
    const gone = ['fetch', 'process', 'require', 'setTimeout', 'Bun', 'crypto', 'console', 'WebAssembly', 'script', 'nixie'];
    const { area }: { area: string } = { area: new Date().toISOString() };
    return [gone.filter((name) => name in globalThis), area, new Date().getHours(), Object.keys(nixie)];
  `);

  expect(next).toStrictEqual(
    ctx.buildReturned([[], '2025-12-17T19:33:20.000Z', 6, ['beds', 'letters', 'seedTrays']]),
  );
});

test('it reads an ISO time, but not one with the weekday that nixie shows a model', async () => {
  const ctx = await setupTest();

  const next = await ctx.run(`
    const shown = new Date('2027-01-01T09:00:00+11:00');
    return [shown.getTime(), shown.getHours(), new Date('2027-01-01T09:00:00+11:00 (Friday)').getTime()];
  `);

  expect(next).toMatchObject({ end: { value: [1_798_754_400_000, 9, null] } });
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
] as const)('it ends %s', async (_name, code, ended) => {
  const ctx = await setupTest();
  const next5 = await ctx.run(code);

  expect(next5).toStrictEqual(ended);

  // The next script starts clean.
  const next6 = await ctx.run('return 1');

  expect(next6).toStrictEqual(ctx.buildReturned(1));
});

test('it says what is wrong with a script that does not parse, or returns what JSON cannot hold', async () => {
  const ctx = await setupTest();
  const next7 = await ctx.run('const bed = 1;\nconst = 3;');

  expect(next7).toMatchObject({
    end: { kind: 'threw', message: expect.stringMatching(/^SyntaxError: .*line 2/u) },
  });

  const next8 = await ctx.run('return 10n');

  expect(next8).toMatchObject({ end: { kind: 'threw' } });

  const next9 = await ctx.run('const me = {}; me.me = me; return me');

  expect(next9).toMatchObject({ end: { kind: 'threw' } });
});

test('it still wants what the script asked for and never waited for', async () => {
  const ctx = await setupTest();
  const next = await ctx.run(`nixie.letters.send({ to: 'robin' }); return 'posted';`);

  expect(next).toMatchObject({
    wants: [{ operation: 'letters.send' }],
    end: { kind: 'returned', value: 'posted' },
  });
});
