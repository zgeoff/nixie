import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readPublicNames } from './read-public-names.ts';

async function setupTest() {
  const root = await mkdtemp(join(tmpdir(), 'nixie-public-names-'));

  onTestFinished(() => rm(root, { recursive: true, force: true }));

  const write = (path: string, text: string) => Bun.write(join(root, path), text);

  await write(
    'modules/kernel/package.json',
    JSON.stringify({
      name: '@heynixie/kernel',
      exports: { '.': './src/index.ts', './test-utils': './src/test-utils/index.ts' },
    }),
  );

  await write('modules/kernel/src/test-utils/index.ts', '');

  return {
    write,
    readPublicNames: () => readPublicNames(root),
  };
}

test('it reads the list as it stands beside the names the code has, sorted', async () => {
  const ctx = await setupTest();

  await ctx.write('modules/kernel/public-names.txt', '@heynixie/kernel rake\n');
  await ctx.write('modules/kernel/src/index.ts', "export { rake, hose } from './tools.ts';");

  await ctx.write(
    'modules/kernel/src/tools.ts',
    'export const rake = 1; export const hose = 2; export const secret = 3;',
  );

  const names = await ctx.readPublicNames();

  expect(names).toStrictEqual({
    listed: ['@heynixie/kernel rake'],
    expected: ['@heynixie/kernel hose', '@heynixie/kernel rake'],
  });
});

test('it reads an empty list when the file does not exist', async () => {
  const ctx = await setupTest();

  await ctx.write('modules/kernel/src/index.ts', 'export const rake = 1;');

  const names = await ctx.readPublicNames();

  expect(names).toStrictEqual({ listed: [], expected: ['@heynixie/kernel rake'] });
});

test('it lists the names that an export * passes on', async () => {
  const ctx = await setupTest();

  await ctx.write('modules/kernel/src/index.ts', "export type * from './types.ts';");
  await ctx.write('modules/kernel/src/types.ts', 'export interface Bed { readonly rows: number }');

  const names = await ctx.readPublicNames();

  expect(names.expected).toStrictEqual(['@heynixie/kernel Bed', '@heynixie/kernel Bed.rows']);
});

test('it says which entry a name comes from', async () => {
  const ctx = await setupTest();

  await ctx.write('modules/kernel/src/index.ts', 'export const rake = 1;');
  await ctx.write('modules/kernel/src/test-utils/index.ts', 'export const hose = 1;');

  const names = await ctx.readPublicNames();

  expect(names).toStrictEqual({
    listed: [],
    expected: ['@heynixie/kernel rake', '@heynixie/kernel/test-utils hose'],
  });
});

test('it lists a member under the type that declares it, once', async () => {
  const ctx = await setupTest();

  await ctx.write('modules/kernel/src/index.ts', "export type { Read, Write } from './types.ts';");

  await ctx.write(
    'modules/kernel/src/types.ts',
    `export interface Read { readonly nowMs: number }
     export interface Write extends Read { readonly hold: (reason: string) => Promise<Read> }`,
  );

  const names = await ctx.readPublicNames();

  expect(names).toStrictEqual({
    listed: [],
    expected: [
      '@heynixie/kernel Read',
      '@heynixie/kernel Read.nowMs',
      '@heynixie/kernel Write',
      '@heynixie/kernel Write.hold',
    ],
  });
});

test('it lists the members of a type that no entry exports under the member that holds it', async () => {
  const ctx = await setupTest();

  await ctx.write('modules/kernel/src/index.ts', "export type { Kit } from './kit.ts';");

  await ctx.write(
    'modules/kernel/src/kit.ts',
    `import type { Parts } from './parts.ts';
     export interface Kit { readonly feature: (parts: Parts | null) => { readonly name: string } }`,
  );

  await ctx.write(
    'modules/kernel/src/parts.ts',
    'export interface Parts { readonly about?: string; readonly inner: readonly Parts[] }',
  );

  const names = await ctx.readPublicNames();

  expect(names).toStrictEqual({
    listed: [],
    expected: [
      '@heynixie/kernel Kit',
      '@heynixie/kernel Kit.feature',
      '@heynixie/kernel Kit.feature.about',
      '@heynixie/kernel Kit.feature.inner',
      '@heynixie/kernel Kit.feature.name',
    ],
  });
});

test('it follows a type through an export * and through another package', async () => {
  const ctx = await setupTest();

  await ctx.write('modules/kernel/src/index.ts', "export type { Sent } from './types.ts';");
  await ctx.write('modules/kernel/src/types.ts', "export type * from './sent.ts';");

  await ctx.write(
    'modules/kernel/src/sent.ts',
    "import type { Note } from '@heynixie/notes'; export type Sent = { readonly note: Note };",
  );

  await ctx.write(
    'modules/notes/package.json',
    JSON.stringify({ name: '@heynixie/notes', exports: { '.': './src/index.ts' } }),
  );

  await ctx.write('modules/notes/src/index.ts', 'export interface Note { readonly text: string }');

  const names = await ctx.readPublicNames();

  expect(names).toStrictEqual({
    listed: [],
    expected: [
      '@heynixie/kernel Sent',
      '@heynixie/kernel Sent.note',
      '@heynixie/kernel Sent.note.text',
    ],
  });
});

test('it lists a type exported under another name by that name', async () => {
  const ctx = await setupTest();

  await ctx.write(
    'modules/kernel/src/index.ts',
    "export type { Inner as Outer } from './types.ts';",
  );

  await ctx.write(
    'modules/kernel/src/types.ts',
    'export interface Inner { readonly depthCm: number }',
  );

  const names = await ctx.readPublicNames();

  expect(names).toStrictEqual({
    listed: [],
    expected: ['@heynixie/kernel Outer', '@heynixie/kernel Outer.depthCm'],
  });
});

test.each([
  {
    title: 'the keys of an exported object, and no key inside a call that builds no schema',
    source: 'export const field = { time: () => build({ hidden: 1 }), "own-text": 1 } as const;',
    members: ['field.time', "field['own-text']"],
  },
  {
    title: 'the keys of a schema that a function returns, and no option of its other calls',
    source:
      'export const field = () => z.object({ on: z.string({ error: "hidden" }) }).refine(check, { hidden: 1 }).meta({ hidden: 2 });',
    members: ['field.on'],
  },
  {
    title: 'the keys of the schemas inside a schema',
    source:
      'export const field = z.array(z.union([z.object({ on: z.strictObject({ atMs: z.int() }) }), z.looseObject({ off: z.int() })]));',
    members: ['field.off', 'field.on', 'field.on.atMs'],
  },
  {
    title: 'the keys of a schema that a later call takes',
    source: 'export const field = z.object({ on: z.string() }).or(z.object({ off: z.string() }));',
    members: ['field.off', 'field.on'],
  },
  {
    title: 'no key that a function inside a schema gives',
    source:
      'export const field = z.preprocess(() => { return { hidden: 1 }; }, z.object({ on: z.string() }));',
    members: ['field.on'],
  },
  {
    title: 'the keys that a schema adds to another',
    source:
      'export const field = z.object({ on: z.string() }).extend({ off: z.string() }).optional();',
    members: ['field.off', 'field.on'],
  },
  {
    title: 'what an annotation says of a value, in place of the value',
    source: 'export const field: { readonly shown: number } = { shown: 1, ...{ hidden: 2 } };',
    members: ['field.shown'],
  },
  {
    title: 'what an annotation says of a value that another const holds',
    source: 'const inner = { hidden: 1 }; export const field: { readonly shown: number } = inner;',
    members: ['field.shown'],
  },
  {
    title: 'what a function takes and returns, and nothing in its body',
    source:
      'export function field(options: { readonly loud: boolean }): { readonly said: string } { const inside = { hidden: 1 }; return speak(inside); }',
    members: ['field.loud', 'field.said'],
  },
  {
    title: 'the signature of a function that a function returns',
    source: 'export function field() { return (parts: { readonly about: string }) => parts; }',
    members: ['field.about'],
  },
  {
    title: 'the keys of the object that an arrow function returns',
    source: 'export const field = () => ({ depthCm: 1 });',
    members: ['field.depthCm'],
  },
  {
    title: 'the members of a class that others can read',
    source:
      'export class field extends Error { readonly place: string; private inner = 1; #own = 2; constructor(options: { readonly origin: string }) { super(); } }',
    members: ['field.origin', 'field.place'],
  },
  {
    title: 'every branch of a union and an intersection',
    source:
      "export type field = { readonly kind: 'done' } | ({ readonly why: string } & { readonly atMs: number });",
    members: ['field.atMs', 'field.kind', 'field.why'],
  },
  {
    title: 'what a conditional type gives, and not what it compares with',
    source:
      'export type field<T> = T extends { readonly hidden: infer V } ? { readonly given: V } : never;',
    members: ['field.given'],
  },
  {
    title: 'no brand and no member under a symbol',
    source:
      'const mark = Symbol("mark"); export type field = string & { readonly __field: true; readonly [mark]: true };',
    members: [],
  },
  {
    title: 'no member of a type that shares its name with a type parameter',
    source:
      'interface Input { readonly hidden: string } export type field<Input> = { readonly of: Input };',
    members: ['field.of'],
  },
  {
    title: 'the members of the object that a typeof names',
    source: 'const tools = { rake: 1 }; export type field = typeof tools;',
    members: ['field.rake'],
  },
])('it lists $title', async (row) => {
  const ctx = await setupTest();

  await ctx.write('modules/kernel/src/index.ts', row.source);

  const names = await ctx.readPublicNames();

  expect(names).toStrictEqual({
    listed: [],
    expected: ['field', ...row.members].map((name) => `@heynixie/kernel ${name}`),
  });
});

test('it leaves out the members of the store, and lists those of a kernel type of that name', async () => {
  const ctx = await setupTest();

  await ctx.write(
    'modules/kernel/src/index.ts',
    `import type { Store as Saved } from '@heynixie/storage';
     interface Store { readonly shown: string }
     export interface Plan { readonly saved: Saved; readonly store: Store }`,
  );

  await ctx.write(
    'modules/storage/package.json',
    JSON.stringify({ name: '@heynixie/storage', exports: { '.': './src/types.ts' } }),
  );

  await ctx.write('modules/storage/src/types.ts', 'export interface Store { readonly hidden: 1 }');

  const names = await ctx.readPublicNames();

  expect(names).toStrictEqual({
    listed: [],
    expected: [
      '@heynixie/kernel Plan',
      '@heynixie/kernel Plan.saved',
      '@heynixie/kernel Plan.store',
      '@heynixie/kernel Plan.store.shown',
    ],
  });
});

test('it refuses a file that does not parse', async () => {
  const ctx = await setupTest();

  await ctx.write('modules/kernel/src/index.ts', 'export const = 1;');

  await expect(ctx.readPublicNames()).rejects.toThrowWithMessage(
    SyntaxError,
    /^modules\/kernel\/src\/index\.ts does not parse: /u,
  );
});
