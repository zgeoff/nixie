import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { readOxcParser } from '@zgeoff/chex/src/test-layout/read-oxc-parser.ts';
import nixiePlugin from './nixie-plugin.js';
import { collectRuleReports } from './test-utils/collect-rule-reports.ts';

interface RuleInput {
  readonly file: string;
  readonly source: string;
  readonly options?: unknown;
}

async function setupTest() {
  const root = join(import.meta.dir, '../..');

  const parser = await readOxcParser();

  return {
    collectReports: (name: keyof typeof nixiePlugin.rules, input: RuleInput) =>
      collectRuleReports(parser, nixiePlugin.rules[name], {
        path: join(root, input.file),
        source: input.source,
        options: input.options,
      }),
  };
}

test('it refuses a model adapter at the former settings path outside start', async () => {
  const ctx = await setupTest();

  const reports = ctx.collectReports('choose-in-start', {
    file: 'apps/nixie/src/model-guest/pick-model-settings.ts',
    source: "import { parseProviderProfile } from '@heynixie/model-provider';\n",
    options: { allow: ['apps/nixie/src/start/'] },
  });

  expect(reports).toStrictEqual([
    { messageId: 'chosen', data: { what: 'an adapter (`@heynixie/model-provider`)' } },
  ]);
});

test.each([
  {
    state: 'a module-level Map',
    file: 'libs/omega/src/index.ts',
    source: 'export const handlers = new Map<string, string>();\n',
    report: { messageId: 'registry', data: { name: 'handlers', type: 'Map' } },
  },
  {
    state: 'a module-level let',
    file: 'libs/omega/src/index.ts',
    source: 'let count = 0;\n\nexport function addCount() {\n  count += 1;\n\n  return count;\n}\n',
    report: { messageId: 'mutable', data: { kind: 'let', name: 'count' } },
  },
  {
    state: 'a schema file',
    file: 'libs/omega/src/omega-schema.ts',
    source: 'export const omegaSchema = ["omega_items"];\n',
    report: { messageId: 'schema', data: { file: 'omega-schema.ts' } },
  },
])('it refuses $state in a lib', async (row) => {
  const ctx = await setupTest();

  const reports = ctx.collectReports('no-lib-state', { file: row.file, source: row.source });

  expect(reports).toStrictEqual([row.report]);
});

test.each([
  {
    choice: 'an adapter',
    source:
      "import { openStore } from '@heynixie/store-sqlite';\n\nexport function openAlphaStore(path: string) {\n  return openStore(path);\n}\n",
    what: 'an adapter (`@heynixie/store-sqlite`)',
  },
  {
    choice: 'the clock',
    source:
      "import { systemClock } from '@zgeoff/std';\n\nexport function readAlphaTime() {\n  return systemClock.now();\n}\n",
    what: 'the clock (`systemClock`)',
  },
  {
    choice: 'an ID',
    source: 'export function createAlphaID() {\n  return crypto.randomUUID();\n}\n',
    what: 'the ID source (`crypto.randomUUID()`)',
  },
  {
    choice: 'the clock through a re-export',
    source: "export { systemClock } from '@zgeoff/std';\n",
    what: 'the clock (`systemClock`)',
  },
  {
    choice: 'the clock through a re-export of every name',
    source: "export * from '@zgeoff/std';\n",
    what: 'the clock (`systemClock`)',
  },
])('it refuses a distribution that chooses $choice outside start', async (row) => {
  const ctx = await setupTest();

  const reports = ctx.collectReports('choose-in-start', {
    file: 'apps/nixie/src/alpha/alpha.ts',
    source: row.source,
    options: { allow: ['apps/nixie/src/start/'] },
  });

  expect(reports).toStrictEqual([{ messageId: 'chosen', data: { what: row.what } }]);
});

test.each([
  {
    place: 'an adapter in start',
    file: 'apps/nixie/src/start/open-start-store.ts',
    source:
      "import { openStore } from '@heynixie/store-sqlite';\n\nexport function openStartStore(path: string) {\n  return openStore(path);\n}\n",
  },
  {
    place: 'an ID in an entry file',
    file: 'apps/nixie/src/run-nixie-command.ts',
    source: 'export function runNixieCommand() {\n  return crypto.randomUUID();\n}\n',
  },
  {
    place: "an adapter's type outside start",
    file: 'apps/nixie/src/alpha/alpha-store.ts',
    source:
      "import type { openStore } from '@heynixie/store-sqlite';\n\nexport type AlphaStore = ReturnType<typeof openStore>;\n",
  },
])('it accepts $place', async (row) => {
  const ctx = await setupTest();

  const reports = ctx.collectReports('choose-in-start', {
    file: row.file,
    source: row.source,
    options: { allow: ['apps/nixie/src/start/', 'apps/nixie/src/run-nixie-command.ts'] },
  });

  expect(reports).toStrictEqual([]);
});

test.each([
  {
    what: 'node:fs',
    source: "import { existsSync } from 'node:fs';\n\nexport const isHere = existsSync('/bed');\n",
  },
  {
    what: 'fs/promises',
    source:
      "export async function readBed() {\n  return (await import('fs/promises')).readFile('/bed');\n}\n",
  },
  { what: 'node:net', source: "export { connect } from 'node:net';\n" },
  { what: 'node:fs', source: "export const bed = require('node:fs').readFileSync('/bed');\n" },
  { what: 'node:fs', source: "import fs = require('node:fs');\n\nfs.readFileSync('/bed');\n" },
  { what: 'node:fs/promises', source: 'export const disk = await import(`node:fs/promises`);\n' },
  {
    what: 'a module named by an expression',
    source: 'export const load = (name) => import(name);\n',
  },
  { what: 'node:sqlite', source: "export { DatabaseSync } from 'node:sqlite';\n" },
  {
    what: 'process.getBuiltinModule',
    source: "export const disk = process.getBuiltinModule('fs');\n",
  },
  { what: 'process.loadEnvFile', source: "process.loadEnvFile('bed.env');\n" },
  { what: 'fetch', source: 'const request = fetch;\n\nexport const shed = { request };\n' },
  { what: 'require', source: "const load = require;\n\nload('node:fs');\n" },
  {
    what: 'loadEnvFile',
    source: "const { loadEnvFile } = process;\n\nloadEnvFile('bed.env');\n",
  },
  { what: 'fetch', source: 'const { fetch: request } = globalThis;\n\nrequest();\n' },
  { what: 'fetch', source: 'export const shed = buildShed({ fetch });\n' },
  { what: 'WebSocket', source: 'export const shed = buildShed(WebSocket);\n' },
  { what: 'bun', source: "import { spawn } from 'bun';\n\nspawn(['ls']);\n" },
  { what: 'Bun.file', source: "export const bed = Bun.file('/bed');\n" },
  { what: 'Bun.serve', source: "export const shed = globalThis.Bun['serve']({ port: 0 });\n" },
  { what: 'Bun', source: "const { write } = Bun;\n\nwrite('/bed', '');\n" },
  { what: 'fetch', source: "export const page = fetch('https://garden.test');\n" },
  { what: 'fetch', source: "export const page = globalThis.fetch('https://garden.test');\n" },
  { what: 'WebSocket', source: "export const socket = new WebSocket('wss://garden.test');\n" },
])('it refuses an app file outside the entry point that opens $what', async (row) => {
  const ctx = await setupTest();

  const reports = ctx.collectReports('open-in-entry', {
    file: 'apps/nixie/src/alpha/alpha.ts',
    source: row.source,
    options: { allow: ['apps/nixie/src/main.ts'] },
  });

  expect(reports).toStrictEqual([{ messageId: 'opened', data: { what: row.what } }]);
});

test.each([
  { how: 'by passing Bun on', source: 'readBed(Bun);\n' },
  {
    how: 'through a default value',
    source: 'export function openShed(url, Socket = WebSocket) {\n  return new Socket(url);\n}\n',
  },
  {
    how: 'through a shared helper that reads a file',
    source:
      "import { readOptionalText } from '@zgeoff/std';\n\nexport const bed = await readOptionalText('/bed');\n",
  },
  { how: 'by passing Bun on in an object', source: 'export const shed = buildShed({ Bun });\n' },
  {
    how: 'through a default after ??',
    source: 'export const buildShed = (given) => ({ request: given ?? fetch });\n',
  },
  {
    how: 'through a default for a name taken out of an object',
    source: 'export const openShed = ({ Socket = WebSocket }) => new Socket();\n',
  },
  {
    how: 'through a default taken apart',
    source: 'export const openShed = ({ fetch: request } = globalThis) => request();\n',
  },
  {
    how: 'through a name set later',
    source: 'let runtime;\n\nruntime = Bun;\n\nexport const read = () => runtime;\n',
  },
  {
    how: 'by passing on a shared helper that reads a file',
    source: "export { readOptionalText as readBed } from '@zgeoff/std';\n",
  },
  { how: 'by passing on every shared helper', source: "export * from '@zgeoff/std';\n" },
  {
    how: 'through a namespace of the shared helpers',
    source: "import * as std from '@zgeoff/std';\n\nexport const read = std.readOptionalText;\n",
  },
  {
    how: 'through the shared helpers named as nixie runs',
    source: "export const read = (await import('@zgeoff/std')).readOptionalText;\n",
  },
  {
    how: 'through a default with its type checked',
    source:
      'export const openShed = (Socket = WebSocket satisfies typeof WebSocket) => new Socket();\n',
  },
  {
    how: 'through the shared helpers under one name',
    source: "import std = require('@zgeoff/std');\n\nexport const read = std.readOptionalText;\n",
  },
  {
    how: 'through a quoted name taken out of an object',
    source:
      "export const openShed = ({ ['fetch']: request } = globalThis satisfies object) => request();\n",
  },
  {
    how: 'through the shared lock on a file',
    source:
      "import { withFileLock } from '@zgeoff/std/with-file-lock';\n\nexport const lock = withFileLock;\n",
  },
])('it refuses an app file outside the entry point that opens something $how', async (row) => {
  const ctx = await setupTest();

  const reports = ctx.collectReports('open-in-entry', {
    file: 'apps/nixie/src/alpha/alpha.ts',
    source: row.source,
    options: { allow: ['apps/nixie/src/main.ts'] },
  });

  expect(reports).toStrictEqual([{ messageId: 'opened', data: { what: expect.any(String) } }]);
});

test.each([
  {
    place: 'an entry point that opens a file',
    file: 'apps/nixie/src/main.ts',
    source: "import { readFile } from 'node:fs/promises';\n\nawait readFile('/bed');\n",
  },
  {
    place: "a file system's type",
    file: 'apps/nixie/src/alpha/alpha.ts',
    source: "import type { Stats } from 'node:fs';\n\nexport type Bed = Stats;\n",
  },
  {
    place: "a type passed on from a file system's module",
    file: 'apps/nixie/src/alpha/alpha.ts',
    source: "export { type Stats } from 'node:fs';\n",
  },
  {
    place: 'a module of the runtime that opens nothing',
    file: 'apps/nixie/src/alpha/alpha.ts',
    source: "import { join } from 'node:path';\n\nexport const bed = join('a', 'b');\n",
  },
  {
    place: 'an import from Bun that opens nothing',
    file: 'apps/nixie/src/alpha/alpha.ts',
    source:
      "import { deepEquals, type BunFile } from 'bun';\n\nexport const isSame = deepEquals([], []);\n",
  },
  {
    place: 'a request on the network that nixie passes in',
    file: 'apps/nixie/src/alpha/alpha.ts',
    source:
      "export function readBed(network, pass) {\n  return network.fetch(pass, 'https://garden.test');\n}\n",
  },
  {
    place: 'a part of Bun that opens nothing',
    file: 'apps/nixie/src/alpha/alpha.ts',
    source: 'export const isSame = Bun.deepEquals([], []);\n',
  },
  {
    place: "Bun's YAML parser, which reads text alone",
    file: 'apps/nixie/src/alpha/alpha.ts',
    source: "export const beds = Bun.YAML.parse('beds: 3');\n",
  },
  {
    place: 'a shared helper that opens nothing',
    file: 'apps/nixie/src/alpha/alpha.ts',
    source:
      "import { type readOptionalText, isRecord } from '@zgeoff/std';\n\nexport const isBed = isRecord({});\nexport type Read = typeof readOptionalText;\n",
  },
  {
    place: 'a default that opens nothing',
    file: 'apps/nixie/src/alpha/alpha.ts',
    source: 'export const readBed = ({ fetch = null }, name = Bun.version) => fetch ?? name;\n',
  },
])('it accepts $place', async (row) => {
  const ctx = await setupTest();

  const reports = ctx.collectReports('open-in-entry', {
    file: row.file,
    source: row.source,
    options: { allow: ['apps/nixie/src/main.ts'] },
  });

  expect(reports).toStrictEqual([]);
});

test.each([
  {
    file: 'modules/memory/src/pick-triggers.ts',
    source: "const triggers = ['time.at'];\n",
    data: { name: 'time.at', owner: 'time', namer: 'modules/memory' },
  },
  {
    file: 'libs/contract/src/read-export.ts',
    source: "type Export = InputOf<'log.export'>;\n",
    data: { name: 'log.export', owner: 'log-export', namer: 'libs/contract' },
  },
  {
    file: 'modules/rules/src/describe.ts',
    source: 'const type = `notebook.note`;\n',
    data: { name: 'notebook.note', owner: 'notebook', namer: 'modules/rules' },
  },
  {
    file: 'apps/web/src/features/files/files-module.ts',
    source: "const watch = { eventKindPrefix: 'code.' };\n",
    data: {
      name: 'code.',
      owner: 'code',
      namer: 'apps/web/src/features/files, as modules/files,',
    },
  },
  {
    file: 'apps/web/src/system/questions/card.tsx',
    source: "const press = usePress('rules.change');\n",
    data: { name: 'rules.change', owner: 'rules', namer: 'the web client outside its features' },
  },
])('it refuses $data.name in $file, whose package does not depend on it', async (row) => {
  const ctx = await setupTest();

  const reports = ctx.collectReports('declared-names', { file: row.file, source: row.source });

  expect(reports).toStrictEqual([{ messageId: 'undeclared', data: row.data }]);
});

test.each([
  {
    file: 'apps/web/src/features/memory/memory-page.tsx',
    source: 'const link = <Link to="/notebook/$noteID" />;\n',
    data: {
      name: '/notebook/$noteID',
      owner: 'notebook',
      namer: 'apps/web/src/features/memory, as modules/memory,',
    },
  },
  {
    file: 'apps/web/src/system/activity/activity-page.tsx',
    source: "const to = '/triggers';\n",
    data: {
      name: '/triggers',
      owner: 'triggers',
      namer: 'the web client outside its features',
    },
  },
])('it refuses a link to $data.name in $file, whose module does not own the page', async (row) => {
  const ctx = await setupTest();

  const reports = ctx.collectReports('declared-names', { file: row.file, source: row.source });

  expect(reports).toStrictEqual([{ messageId: 'route', data: row.data }]);
});

test.each([
  {
    what: "a package's own name",
    file: 'modules/notebook/src/constants.ts',
    source: "export const NOTE = 'notebook.note';\n",
  },
  {
    what: 'a name of a package that it depends on',
    file: 'modules/time/src/constants.ts',
    source: "export const SET = 'timers.set';\n",
  },
  {
    what: "a core package's name on a feature's page",
    file: 'apps/web/src/features/memory/memory-module.tsx',
    source: "const type = 'files.file';\n",
  },
  {
    what: "a link to the feature's own page",
    file: 'apps/web/src/features/notebook/note-page.tsx',
    source: "const to = '/notebook/$noteID';\n",
  },
  {
    what: "a link to the shell's page and to the home page",
    file: 'apps/web/src/features/memory/memory-page.tsx',
    source: "const links = ['/activity', '/'];\n",
  },
  {
    what: 'a path outside the web client that a page also has',
    file: 'libs/contract/src/client/open-file.ts',
    source: "const path = '/files';\n",
  },
  {
    what: "a core package's name in the web client",
    file: 'apps/web/src/system/live/constants.ts',
    source: "export const ERASED = 'events.erased';\n",
  },
  {
    what: 'an example in a sentence',
    file: 'modules/rules/src/schema.ts',
    source: "const text = 'An effect, such as notebook.write.';\n",
  },
  {
    what: 'text that no package declares',
    file: 'modules/rules/src/open.ts',
    source: "const file = 'tasks.json';\n",
  },
  {
    what: "another feature's name in a test",
    file: 'modules/rules/src/open.test.ts',
    source: "const type = 'notebook.note';\n",
  },
])('it accepts $what', async (row) => {
  const ctx = await setupTest();

  const reports = ctx.collectReports('declared-names', { file: row.file, source: row.source });

  expect(reports).toStrictEqual([]);
});

test.each([
  { what: 'a let', source: 'let tasks = null;\n\nexport const read = () => tasks;\n' },
  {
    what: 'an assignment to a property',
    source: 'const held = {};\n\nheld.tasks = 1;\n\nexport const read = () => held.tasks;\n',
  },
  {
    what: 'an assignment to a property',
    source: 'export const bind = (held, tasks) => {\n  held.tasks ??= tasks;\n};\n',
  },
  {
    what: 'an assignment to a property',
    source: 'export const count = (held) => {\n  held.uses += 1;\n};\n',
  },
  {
    what: 'an assignment to a property',
    source: 'export const bind = (held, tasks) => {\n  [held.tasks] = [tasks];\n};\n',
  },
  {
    what: 'an assignment to a property',
    source:
      'export const bind = (held, parts) => {\n  ({ tasks: held.tasks = null, ...held.rest } = parts);\n};\n',
  },
  {
    what: 'an assignment to a property',
    source: 'export const bind = (held, parts) => {\n  for (held.part of parts) {\n  }\n};\n',
  },
  {
    what: 'an assignment to a property',
    source:
      'export const bind = (held: { part?: string }, part: string) => {\n  held.part! = part;\n};\n',
  },
])('it refuses $what where a distribution is built', async (row) => {
  const ctx = await setupTest();

  const reports = ctx.collectReports('assemble-once', {
    file: 'apps/nixie/src/start/build-nixie.ts',
    source: row.source,
  });

  expect(reports).toStrictEqual([{ messageId: 'late', data: { what: row.what } }]);
});

test('it accepts a distribution whose part names one made further down inside a function', async () => {
  const ctx = await setupTest();

  const reports = ctx.collectReports('assemble-once', {
    file: 'apps/nixie/src/start/build-nixie.ts',
    source:
      'export function buildNixie(createRules, createTasks) {\n  const rules = createRules({ grants: { read: () => tasks.read() } });\n  const tasks = createTasks({ rules });\n\n  return { rules, tasks };\n}\n',
  });

  expect(reports).toStrictEqual([]);
});

test.each([
  { how: 'straight', body: 'return { shed: 1, rake: 2 };' },
  { how: 'through a variable', body: 'const made = { shed: 1, rake: 2 };\n\n  return made;' },
  { how: 'as a constant', body: 'return { shed: 1, rake: 2 } as const;' },
  {
    how: 'beside a copy of its own ctx',
    body: 'const ctx = openYard();\n\n  return { ...ctx, shed: 1, rake: 2 };',
  },
])('it refuses a member that setupTest returns $how and the file never reads', async (row) => {
  const ctx = await setupTest();

  const reports = ctx.collectReports('used-setup', {
    file: 'modules/alpha/src/alpha.test.ts',
    source: `async function setupTest() {\n  ${row.body}\n}\n\nconst ctx = await setupTest();\n\nopenShed(ctx);\n\nfunction openShed(given) {\n  return given.shed;\n}\n`,
  });

  expect(reports).toStrictEqual([{ messageId: 'unused', data: { name: 'rake' } }]);
});

test.each([
  { how: 'by its name', use: 'const ctx = setupTest();\n\nexpect(ctx.rake).toBe(2);\n' },
  { how: 'taken apart', use: 'const { rake } = setupTest();\n' },
  {
    how: 'by a name in a string',
    use: "const ctx = setupTest();\n\nexpect(ctx['rake']).toBe(2);\n",
  },
  {
    how: 'by code the file imports',
    use: "import { dig } from './dig.ts';\n\nconst ctx = setupTest();\n\ndig(ctx);\n",
  },
  {
    how: 'by code the file imports, straight from setupTest',
    use: "import { dig } from './dig.ts';\n\ndig(setupTest());\n",
  },
  { how: 'by a copy of the whole result', use: 'const ctx = setupTest();\n\ndig({ ...ctx });\n' },
])('it accepts a member of setupTest that is read $how', async (row) => {
  const ctx = await setupTest();

  const reports = ctx.collectReports('used-setup', {
    file: 'modules/alpha/src/alpha.test.ts',
    source: `function setupTest() {\n  return { rake: 2 };\n}\n\n${row.use}`,
  });

  expect(reports).toStrictEqual([]);
});

test.each([
  { how: 'alone', drawn: 'read.isSuccess ? <AlphaForm /> : null' },
  {
    how: 'inside other elements',
    drawn: 'read.isSuccess ? <><p>{on && <AlphaForm />}</p></> : null',
  },
  {
    how: 'on each row of a list',
    drawn: 'read.isSuccess ? <ul>{read.data.map((row) => <AlphaForm row={row} />)}</ul> : null',
  },
  { how: 'on two reads', drawn: 'read.isSuccess && other.isSuccess ? <AlphaForm /> : null' },
])('it refuses a component drawn only on a successful read, $how', async (row) => {
  const ctx = await setupTest();

  const reports = ctx.collectReports('keep-forms', {
    file: 'apps/web/src/features/alpha/alpha-page.tsx',
    source: `export const page = ${row.drawn};\n`,
  });

  expect(reports).toStrictEqual([{ messageId: 'dropped' }]);
});

test.each([
  {
    what: 'a component drawn from held data',
    drawn: 'read.data === undefined ? null : <AlphaForm />',
  },
  {
    what: 'a component drawn on success or from held data',
    drawn: 'read.isSuccess || read.data !== undefined ? <AlphaForm /> : null',
  },
  { what: 'words drawn on success', drawn: 'read.isSuccess ? <p>Saved.</p> : null' },
])('it accepts $what', async (row) => {
  const ctx = await setupTest();

  const reports = ctx.collectReports('keep-forms', {
    file: 'apps/web/src/features/alpha/alpha-page.tsx',
    source: `export const page = ${row.drawn};\n`,
  });

  expect(reports).toStrictEqual([]);
});

test.each([
  { drawn: '<button type="button">Save</button>', data: { element: 'button', part: 'Pressable' } },
  { drawn: '<select />', data: { element: 'select', part: 'Select' } },
  { drawn: '<textarea />', data: { element: 'textarea', part: 'TextArea' } },
  { drawn: '<dialog />', data: { element: 'dialog', part: 'Dialog' } },
  { drawn: '<input />', data: { element: 'input', part: 'TextField, TickRow or Radio' } },
  {
    drawn: '<input type="checkbox" />',
    data: { element: 'input', part: 'TextField, TickRow or Radio' },
  },
  {
    drawn: '<input type={kind} />',
    data: { element: 'input', part: 'TextField, TickRow or Radio' },
  },
])('it refuses a feature that draws its own $drawn', async (row) => {
  const ctx = await setupTest();

  const reports = ctx.collectReports('use-shared-parts', {
    file: 'apps/web/src/features/alpha/alpha-page.tsx',
    source: `export const page = ${row.drawn};\n`,
  });

  expect(reports).toStrictEqual([{ messageId: 'drawn', data: row.data }]);
});

test.each([
  { style: "borderInlineStartWidth: '3px'" },
  { style: "borderLeftWidth: { base: '0', lg: '4px' }" },
  { style: "borderLeft: '2px solid red'" },
])('it refuses the stripe $style', async (row) => {
  const ctx = await setupTest();

  const reports = ctx.collectReports('use-shared-parts', {
    file: 'apps/web/src/system/alpha/alpha-card.tsx',
    source: `export const card = css({ ${row.style} });\n`,
  });

  expect(reports).toStrictEqual([{ messageId: 'stripe' }]);
});

test.each([
  {
    what: 'a file picker in a feature',
    file: 'apps/web/src/features/alpha/alpha-page.tsx',
    source: 'export const page = <input hidden type="file" />;\n',
  },
  {
    what: 'a button in a shared part',
    file: 'libs/design-system/src/alpha/alpha.tsx',
    source: 'export const part = <button type="button" />;\n',
  },
  {
    what: 'a button in a test',
    file: 'apps/web/src/features/alpha/alpha-page.test.tsx',
    source: 'export const page = <button type="button" />;\n',
  },
  {
    what: 'a hairline between two columns',
    file: 'apps/web/src/features/alpha/alpha-page.tsx',
    source: "export const page = css({ borderInlineStartWidth: { base: '0', lg: '1px' } });\n",
  },
])('it accepts $what', async (row) => {
  const ctx = await setupTest();

  const reports = ctx.collectReports('use-shared-parts', { file: row.file, source: row.source });

  expect(reports).toStrictEqual([]);
});
