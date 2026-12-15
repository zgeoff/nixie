import { expect, onTestFinished, test } from 'bun:test';
import type { Limits, ProgramBridge } from '@heynixie/core';
import { P, match } from 'ts-pattern';
import { evaluate } from './evaluate.ts';
import { ProgramError } from './program-error.ts';
import { readProperty } from './run-program.ts';

interface Note {
  id: string;
  title: string;
  tag: string;
}

// The bridge stands in for core's dispatch: it records every call, halts the run on a held path or
// a failure, and keeps rejecting later calls once halted, as contract.md says.
function setupTest() {
  const limits: Limits = { timeoutMs: 500, maxSteps: 8, maxResultBytes: 4096, maxCodeBytes: 4096 };

  const notes: Note[] = [
    { id: 'n1', title: 'Prune the pear trees', tag: 'orchard' },
    { id: 'n2', title: 'Buy oat milk', tag: 'groceries' },
  ];

  const holds = new Set<string>();

  const reminders: { id: string; text: string; at: string }[] = [];
  const calls: { path: string; input: unknown }[] = [];
  let halted: string | undefined;

  const haltWith = (message: string): never => {
    halted = message;
    throw new Error(message);
  };

  const respond = (path: string, input: unknown): unknown => {
    calls.push({ path, input });

    if (halted !== undefined) {
      throw new Error(`run halted: ${halted}`);
    }

    if (holds.has(path)) {
      return haltWith(`${path} held`);
    }

    if (path === 'describe' && input === 'notebook') {
      return {
        feature: 'notebook',
        operations: [{ name: 'search', signature: 'search({ tag: string }): Note[]' }],
      };
    }

    if (path === 'describe' && input === 'reminders') {
      return {
        feature: 'reminders',
        operations: [
          { name: 'set', signature: 'set({ text: string; at: string }): { id: string }' },
        ],
      };
    }

    if (path === 'describe') {
      return haltWith(`unknown feature ${String(input)}`);
    }

    if (path === 'notebook.search') {
      const tag = match(input)
        .with({ tag: P.string }, (query) => query.tag)
        .otherwise(() => haltWith('notebook.search needs a tag'));

      return notes.filter((note) => note.tag === tag);
    }

    if (path === 'notebook.save') {
      const note = {
        id: `n${notes.length + 1}`,
        title: match(input)
          .with({ title: P.string }, (draft) => draft.title)
          .otherwise(() => haltWith('notebook.save needs a title')),
        tag: 'inbox',
      };

      notes.push(note);

      return note;
    }

    if (path === 'reminders.set') {
      const reminder = {
        id: `r${reminders.length + 1}`,
        ...match(input)
          .with({ text: P.string, at: P.string }, (draft) => ({ text: draft.text, at: draft.at }))
          .otherwise(() => haltWith('reminders.set needs text and at')),
      };

      reminders.push(reminder);

      return { id: reminder.id };
    }

    return haltWith(`unknown operation ${path}`);
  };

  const bridge: ProgramBridge = {
    call: (path, input) =>
      new Promise((resolve) => {
        resolve(respond(path, input));
      }),
  };

  return {
    bridge,
    notes,
    holds,
    reminders,
    calls,
    run: (
      code: string,
      options: { bridge?: ProgramBridge; limits?: Partial<Limits>; signal?: AbortSignal } = {},
    ) =>
      evaluate(code, options.bridge ?? bridge, {
        signal: options.signal ?? new AbortController().signal,
        limits: { ...limits, ...options.limits },
      }),
  };
}

test('it returns the notebook description for the first execute body', async () => {
  const ctx = setupTest();

  const result = await ctx.run(
    'return await api.describe("notebook") // search({ tag: string }) returns Note[]',
  );

  expect(result).toMatchObject({ feature: 'notebook' });
  expect(ctx.calls).toStrictEqual([{ path: 'describe', input: 'notebook' }]);
});

test('it returns the reminders description for the second execute body', async () => {
  const ctx = setupTest();

  const result = await ctx.run('return await api.describe("reminders")');

  expect(result).toMatchObject({ feature: 'reminders' });
});

test('it sets a reminder from the matching note for the third execute body', async () => {
  const ctx = setupTest();

  const result = await ctx.run(`const notes = await api.notebook.search({ tag: "orchard" })
if (notes.length === 0) return []
return await api.reminders.set({ text: notes[0].title, at: "2030-04-08T09:00:00Z" })`);

  expect(result).toStrictEqual({ id: 'r1' });

  expect(ctx.reminders).toStrictEqual([
    { id: 'r1', text: 'Prune the pear trees', at: '2030-04-08T09:00:00Z' },
  ]);

  expect(ctx.calls.map((call) => call.path)).toStrictEqual(['notebook.search', 'reminders.set']);
});

test('it writes nothing for the third execute body when no note matches', async () => {
  const ctx = setupTest();

  ctx.notes.splice(0, 1);

  const result = await ctx.run(`const notes = await api.notebook.search({ tag: "orchard" })
if (notes.length === 0) return []
return await api.reminders.set({ text: notes[0].title, at: "2030-04-08T09:00:00Z" })`);

  expect(result).toStrictEqual([]);
  expect(ctx.reminders).toStrictEqual([]);
  expect(ctx.calls.map((call) => call.path)).toStrictEqual(['notebook.search']);
});

test('it stops the ask fixture body at the held step and never reaches the second save', () => {
  const ctx = setupTest();

  ctx.notes.splice(0);
  ctx.holds.add('reminders.set');

  const outcome = ctx.run(`const note = await api.notebook.save({ title: "Inspect seedlings" })
await api.reminders.set({ text: note.title, at: "2030-04-08T09:00:00Z" })
return await api.notebook.save({ title: "Reminder scheduled" })`);

  expect(outcome).rejects.toThrow('reminders.set held');
  expect(ctx.notes.map((note) => note.title)).toStrictEqual(['Inspect seedlings']);

  expect(ctx.calls).toStrictEqual([
    { path: 'notebook.save', input: { title: 'Inspect seedlings' } },
    { path: 'reminders.set', input: { text: 'Inspect seedlings', at: '2030-04-08T09:00:00Z' } },
  ]);
});

test.each([
  ['ternary and logical operators', 'const a = 2; return a > 1 && a < 3 ? "mid" : "edge"', 'mid'],
  [
    'optional chaining on a missing note',
    'const notes = []; return notes[0]?.title ?? "none"',
    'none',
  ],
  [
    'a template literal',
    `const n = { title: "Pears" }; return \`note: \${n.title}\``,
    'note: Pears',
  ],
  [
    'nested blocks with if/else',
    'let x = 1; if (x === 2) { return "two" } else { const y = x + 1; return y }',
    2,
  ],
  [
    'an object literal with shorthand',
    'const tag = "orchard"; return { tag, count: 1 }',
    { tag: 'orchard', count: 1 },
  ],
])('it supports %s', (_, code, expected) => {
  const ctx = setupTest();

  expect(ctx.run(code)).resolves.toStrictEqual(expected);
});

test('it passes a guessed operation name to the host, which refuses it', () => {
  const ctx = setupTest();
  const outcome = ctx.run('return await api.notebook.destroy({})');

  expect(outcome).rejects.toThrow('unknown operation notebook.destroy');
});

test('it returns objects as ordinary copies the program cannot share with the host', async () => {
  const ctx = setupTest();

  const result = await ctx.run('return await api.notebook.search({ tag: "orchard" })');

  expect(result).toSatisfy(
    (list) =>
      Array.isArray(list) &&
      Object.getPrototypeOf(list[0]) === Object.prototype &&
      list[0] !== ctx.notes[0],
  );
});

test.each([
  ['process.env', 'return process.env'],
  ['globalThis', 'return globalThis.fetch'],
  ['require', 'return require("fs")'],
  ['dynamic import', 'return await import("node:fs")'],
  ['fetch', 'return await fetch("https://example.invalid")'],
  ['eval', 'return eval("1")'],
  ['Function constructor', 'return Function("return process")()'],
  ['this', 'return this'],
  ['constructor read', 'const n = []; return n.constructor'],
  [
    'constructor via a computed key is never a string literal escape',
    'const n = {}; return n["constructor"]["constructor"]("return process")()',
  ],
  ['__proto__ in a literal', 'return { __proto__: null }'],
  ['an arrow function', 'const f = () => 1; return 1'],
  [
    'an array method',
    'const notes = await api.notebook.search({ tag: "orchard" }); return notes.filter(n => n.tag)',
  ],
  ['a while loop', 'while (true) {}'],
  ['a for loop', 'for (;;) {}'],
  ['try/catch', 'try { await api.reminders.set({}) } catch (e) {} return 1'],
  ['assignment', 'let a = 1; a = 2; return a'],
  ['api as a value', 'const a = api; return a'],
  ['api member without a call', 'return api.notebook'],
  ['api call without await', 'return api.notebook.search({ tag: "x" })'],
  ['api call with a computed name', 'return await api["notebook"].search({ tag: "x" })'],
  ['api.constructor', 'return await api.constructor.call({})'],
  ['an undeclared name', 'return Bun'],
  ['a class', 'class A {}; return 1'],
  ['new', 'return new Date()'],
  ['loose equality', 'return 1 == "1"'],
  ['a regular expression', 'return /a+/'],
  ['the comma operator', 'return (1, 2)'],
  ['shadowing api', 'const api = 1; return api'],
])('it refuses %s before anything runs', (_, code) => {
  const ctx = setupTest();
  const outcome = ctx.run(code);

  expect(outcome).rejects.toBeInstanceOf(ProgramError);
  expect(outcome).rejects.toMatchObject({ kind: 'refused' });
  expect(ctx.calls).toStrictEqual([]);
});

test('it names the unsupported syntax in a refusal so a model can rewrite the program', () => {
  const ctx = setupTest();

  const outcome = ctx.run(
    'const notes = await api.notebook.search({ tag: "a" }); return notes.map(n => n.title)',
  );

  expect(outcome).rejects.toThrow('only api calls are supported; array methods');
});

test.each([
  'evaluate.ts',
  'collect-problems.ts',
  'run-program.ts',
  'to-data.ts',
  'constants.ts',
  'program-error.ts',
])('it names no host capability in the source of %s', async (file) => {
  const source = await Bun.file(new URL(file, import.meta.url)).text();

  const imports = [...source.matchAll(/from '(?<name>[^']+)'/gu)].map(
    (found) => found.groups?.['name'] ?? '',
  );

  expect(imports).toSatisfyAll(
    (name: string) =>
      name === 'acorn' ||
      name === 'ts-pattern' ||
      name === '@heynixie/core' ||
      name.startsWith('./'),
  );

  expect(source).not.toMatch(
    /\beval\(|new Function|node:vm|\bprocess\.|\bBun\.|\brequire\(|\bimport\(/u,
  );
});

test('it finds only own data on a property read, never prototype methods', () => {
  const ctx = setupTest();

  const outcome = ctx.run(
    'const o = { a: 1 }; return [o.toString, o.hasOwnProperty, "x".toUpperCase]',
  );

  expect(outcome).resolves.toStrictEqual([undefined, undefined, undefined]);
});

test('it refuses a host value that is not plain data', () => {
  const ctx = setupTest();
  const bridge: ProgramBridge = { call: () => Promise.resolve({ open: () => 'secret' }) };
  const outcome = ctx.run('return await api.describe("x")', { bridge });

  expect(outcome).rejects.toThrow('not plain data (function)');
});

test('it never runs a host getter', () => {
  const ctx = setupTest();
  let ran = false;

  const bridge: ProgramBridge = {
    call: () =>
      Promise.resolve({
        get secret() {
          ran = true;

          return 's';
        },
      }),
  };

  const outcome = ctx.run('return await api.describe("x")', { bridge });

  expect(outcome).rejects.toThrow('accessor property');
  expect(ran).toBe(false);
});

test('it refuses operators on objects, so no conversion method runs', () => {
  const ctx = setupTest();
  const outcome = ctx.run('const o = { a: 1 }; return o + "x"');

  expect(outcome).rejects.toThrow('cannot turn an object into text');
});

test.each([
  ['an api call with no argument', 'return await api.notebook.search()'],
  ['api.describe with two arguments', 'return await api.describe("a", "b")'],
])('it refuses %s before running', (_, code) => {
  const ctx = setupTest();
  const outcome = ctx.run(code);

  expect(outcome).rejects.toThrow('exactly one argument');
  expect(ctx.calls).toStrictEqual([]);
});

test('it keeps api.describe with a non-string name from reaching the bridge', () => {
  const ctx = setupTest();
  const outcome = ctx.run('return await api.describe({ name: "notebook" })');

  expect(outcome).rejects.toThrow('feature name as a string');
  expect(ctx.calls).toStrictEqual([]);
});

test('it holds the deadline when every call settles at once and starves the timer', () => {
  const ctx = setupTest();
  const paths: string[] = [];

  // Holds the thread for 30 ms, so the 40 ms timer cannot fire between calls.
  const bridge: ProgramBridge = {
    call: (path) => {
      paths.push(path);

      const untilMs = performance.now() + 30;

      while (performance.now() < untilMs) {
        // Spin: the timer callback cannot run while the thread is held.
      }

      return Promise.resolve('ok');
    },
  };

  const outcome = ctx.run(
    'await api.describe("a")\nawait api.describe("b")\nawait api.describe("c")\nreturn 1',
    { bridge, limits: { timeoutMs: 40 } },
  );

  expect(outcome).rejects.toThrow('40 ms time limit');
  expect(paths).toStrictEqual(['describe', 'describe']);
});

test.each([
  ['a Date', () => new Date(0), 'class instance'],
  [
    'an array element getter',
    () => {
      const list = [1];

      Object.defineProperty(list, '0', { get: () => 2 });

      return list;
    },
    'accessor property 0',
  ],
  [
    'a huge sparse array',
    () => {
      const list: unknown[] = [];

      list.length = 1_000_000_000;

      return list;
    },
    'more than 10000 values',
  ],
  [
    'data nested past the depth cap',
    () => {
      let value: unknown = 'leaf';

      for (let index = 0; index < 100; index += 1) {
        value = [value];
      }

      return value;
    },
    'nests deeper than 64',
  ],
  [
    'many long keys',
    () =>
      Object.fromEntries(
        Array.from({ length: 100 }, (_, index): [string, number] => [
          `${index}`.padEnd(5000, 'k'),
          1,
        ]),
      ),
    'characters of text',
  ],
])('it refuses a host result with %s without running host code', (_, makeResult, message) => {
  const ctx = setupTest();
  const bridge: ProgramBridge = { call: () => Promise.resolve(makeResult()) };
  const outcome = ctx.run('return await api.describe("x")', { bridge });

  expect(outcome).rejects.toThrow(message);
});

test('it never lets an index read fall through to an inherited property', async () => {
  const ctx = setupTest();
  const holey = [1, 2, 3];

  Reflect.deleteProperty(holey, 1);

  const bridge: ProgramBridge = { call: () => Promise.resolve(holey) };

  // The pollution is the point: it proves a hole in an array reads as undefined, not as this value.
  // oxlint-disable-next-line no-extend-native
  Object.defineProperty(Array.prototype, '1', {
    value: 'leaked',
    configurable: true,
    writable: true,
  });

  onTestFinished(() => {
    Reflect.deleteProperty(Array.prototype, '1');
  });

  const result = await ctx.run(
    'const list = await api.describe("x"); return list[1] === undefined',
    {
      bridge,
    },
  );

  expect(result).toBe(true);
  expect(readProperty(holey, 1)).toBeUndefined();
});

test('it counts each declarator toward the syntax node limit', () => {
  const ctx = setupTest();
  const names = Array.from({ length: 2100 }, (_, index) => `v${index}`).join(', ');
  const outcome = ctx.run(`let ${names}\nreturn 1`, { limits: { maxCodeBytes: 100_000 } });

  expect(outcome).rejects.toThrow('syntax nodes');
});

test('it refuses code over the byte limit', () => {
  const ctx = setupTest();
  const outcome = ctx.run(`return "${'a'.repeat(100)}"`, { limits: { maxCodeBytes: 50 } });

  expect(outcome).rejects.toThrow('limit is 50');
});

test('it stops the program after more api calls than maxSteps', () => {
  const ctx = setupTest();
  const code = Array.from({ length: 4 }, () => 'await api.describe("notebook")').join('\n');
  const outcome = ctx.run(code, { limits: { maxSteps: 3 } });

  expect(outcome).rejects.toThrow('more than 3 api calls');
  expect(ctx.calls).toHaveLength(3);
});

test('it ends a bridge call that never settles at the time limit', () => {
  const ctx = setupTest();
  const bridge: ProgramBridge = { call: () => new Promise(() => {}) };
  const startedMs = performance.now();
  const outcome = ctx.run('return await api.describe("x")', { bridge, limits: { timeoutMs: 50 } });

  expect(outcome).rejects.toThrow('50 ms time limit');
  expect(performance.now() - startedMs).toBeLessThan(400);
});

test('it stops the program when the caller aborts', () => {
  const ctx = setupTest();

  const controller = new AbortController();

  const bridge: ProgramBridge = {
    call: () => {
      controller.abort();

      return new Promise(() => {});
    },
  };

  const outcome = ctx.run('return await api.describe("x")', {
    bridge,
    signal: controller.signal,
  });

  expect(outcome).rejects.toThrow('cancelled');
});

test('it refuses a result over the byte limit', () => {
  const ctx = setupTest();
  const outcome = ctx.run(`return "${'a'.repeat(200)}"`, { limits: { maxResultBytes: 100 } });

  expect(outcome).rejects.toThrow('limit is 100');
});

test('it stops string doubling at the string cap', () => {
  const ctx = setupTest();
  const lines = ['const s0 = "abcdefgh"'];

  for (let index = 1; index <= 20; index += 1) {
    lines.push(`const s${index} = s${index - 1} + s${index - 1}`);
  }

  const outcome = ctx.run(`${lines.join('\n')}\nreturn 1`, { limits: { maxCodeBytes: 100_000 } });

  expect(outcome).rejects.toThrow('string grew past');
});

test('it counts a result built from shared references at its expanded size', () => {
  const ctx = setupTest();
  const lines = ['const a0 = ["x"]'];

  for (let index = 1; index <= 40; index += 1) {
    lines.push(`const a${index} = [a${index - 1}, a${index - 1}]`);
  }

  const outcome = ctx.run(`${lines.join('\n')}\nreturn a40`, {
    limits: { maxCodeBytes: 100_000 },
  });

  expect(outcome).rejects.toThrow('more than 10000 values');
});

test('it counts an input built from shared references at its expanded size', () => {
  const ctx = setupTest();
  const lines = ['const a0 = ["x"]'];

  for (let index = 1; index <= 40; index += 1) {
    lines.push(`const a${index} = [a${index - 1}, a${index - 1}]`);
  }

  const outcome = ctx.run(`${lines.join('\n')}\nreturn await api.notebook.search(a40)`, {
    limits: { maxCodeBytes: 100_000 },
  });

  expect(outcome).rejects.toThrow('the input to notebook.search holds more than 10000 values');
  expect(ctx.calls).toStrictEqual([]);
});

test('it refuses a program over the syntax node limit before running', () => {
  const ctx = setupTest();
  const code = `return [${Array.from({ length: 2100 }, () => '1').join(',')}]`;
  const outcome = ctx.run(code, { limits: { maxCodeBytes: 100_000 } });

  expect(outcome).rejects.toThrow('more than 2000 syntax nodes');
  expect(ctx.calls).toStrictEqual([]);
});

test('it makes no later call when a call settles after the time limit', async () => {
  const ctx = setupTest();
  const gate = Promise.withResolvers<{ ok: boolean }>();
  const paths: string[] = [];

  const bridge: ProgramBridge = {
    call: (path) => {
      paths.push(path);

      return gate.promise;
    },
  };

  const outcome = ctx.run(
    'await api.notebook.search({ tag: "a" })\nreturn await api.reminders.set({})',
    {
      bridge,
      limits: { timeoutMs: 30 },
    },
  );

  const settled = await Promise.allSettled([outcome]);

  expect(settled).toMatchObject([
    { status: 'rejected', reason: { message: expect.stringContaining('30 ms time limit') } },
  ]);

  gate.resolve({ ok: true });

  // A macrotask turn runs after every microtask that the settled call set off.
  await new Promise((resolve) => {
    setImmediate(resolve);
  });

  expect(paths).toStrictEqual(['notebook.search']);
});

test('it hands a rejected bridge call to the caller as the same error object', () => {
  const ctx = setupTest();

  const held = new Error('held by policy');

  const bridge: ProgramBridge = { call: () => Promise.reject(held) };
  const outcome = ctx.run('return await api.reminders.set({})', { bridge });

  expect(outcome).rejects.toBe(held);
});

test('it accepts deep parentheses but refuses deep unary nesting before running', () => {
  const ctx = setupTest();

  const parenthesized = ctx.run(`return ${'('.repeat(200)}1${')'.repeat(200)}`, {
    limits: { maxCodeBytes: 100_000 },
  });

  expect(parenthesized).resolves.toBe(1);

  const negated = ctx.run(`return ${'!'.repeat(200)}1`, { limits: { maxCodeBytes: 100_000 } });

  expect(negated).rejects.toThrow('nests deeper');
});
