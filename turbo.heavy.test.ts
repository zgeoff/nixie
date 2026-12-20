import { expect, onTestFinished, test } from 'bun:test';
import { join } from 'node:path';
import { startBoundaryWorkspace } from './scripts/boundaries/test-utils/start-boundary-workspace.ts';

async function setupTest() {
  const workspace = await startBoundaryWorkspace();

  onTestFinished(() => workspace.remove());

  return {
    workspace,

    // Each file the repo's choose-in-start ignore list names that no longer exists.
    readMissingIgnoredFiles: async () => {
      const text = await Bun.file(join(import.meta.dir, '.oxlintrc.json')).text();

      const config: unknown = Bun.JSONC.parse(text);

      // Every string in a files list under the rule's options, wherever an override sets it.
      const collectFiles = (value: unknown, isInRule: boolean): string[] => {
        if (Array.isArray(value)) {
          return value.flatMap((item: unknown) =>
            isInRule && typeof item === 'string' ? [item] : collectFiles(item, isInRule),
          );
        }

        if (value === null || typeof value !== 'object') {
          return [];
        }

        return Object.entries(value).flatMap(([key, item]: [string, unknown]) =>
          collectFiles(item, (isInRule && key !== 'allow') || key === 'nixie/choose-in-start'),
        );
      };

      const ignored = collectFiles(config, false).filter((file) => file.startsWith('apps/'));
      const missing: string[] = [];

      for (const file of ignored) {
        if (!(await Bun.file(join(import.meta.dir, file)).exists())) {
          missing.push(file);
        }
      }

      return { count: ignored.length, missing };
    },
  };
}

test('it names only files that exist in the ignore list of choose-in-start', async () => {
  const ctx = await setupTest();
  const ignored = await ctx.readMissingIgnoredFiles();

  expect(ignored).toStrictEqual({
    count: expect.toSatisfy((count: number) => count > 0),
    missing: [],
  });
});

test('it fails boundaries when a feature depends on another feature', async () => {
  const ctx = await setupTest();

  await ctx.workspace.writePackage('modules/alpha', 'feature', [
    '@heynixie/agent',
    '@heynixie/beta',
  ]);

  await ctx.workspace.writeFile(
    'modules/alpha/src/index.ts',
    "import { betaName } from '@heynixie/beta';\n\nexport const alphaID = betaName;\n",
  );

  const checks = await ctx.workspace.runChecks();

  expect(checks).toMatchObject({ boundaries: 'fail' });
});

test('it fails boundaries when a feature lists the SQLite store, even for a test helper', async () => {
  const ctx = await setupTest();

  await ctx.workspace.writePackage('modules/alpha', 'feature', [
    '@heynixie/agent',
    '@heynixie/store-sqlite',
  ]);

  await ctx.workspace.writeFile(
    'modules/alpha/src/test-utils/open-test-store.ts',
    "export { openStore as openTestStore } from '@heynixie/store-sqlite';\n",
  );

  const checks = await ctx.workspace.runChecks();

  expect(checks).toStrictEqual({
    boundaries: 'fail',
    lint: ['zgeoff(import-zones)'],
    nameLeaks: 'pass',
    typecheck: 'pass',
  });
});

test('it fails boundaries when core reaches a feature through another core package', async () => {
  const ctx = await setupTest();

  await ctx.workspace.writePackage('modules/storage', 'core', ['@heynixie/beta']);

  await ctx.workspace.writeFile(
    'modules/storage/src/index.ts',
    'export const storageName = "storage";\n',
  );

  await ctx.workspace.writePackage('modules/agent', 'core', ['@heynixie/storage']);

  const checks = await ctx.workspace.runChecks();

  expect(checks).toStrictEqual({
    boundaries: 'fail',
    lint: [],
    nameLeaks: 'pass',
    typecheck: 'pass',
  });
});

test.each([{ tag: 'core' }, { tag: 'adapter' }, { tag: 'lib' }])(
  'it fails boundaries when a new module tags itself $tag',
  async (row) => {
    const ctx = await setupTest();

    await ctx.workspace.writePackage('modules/gamma', row.tag, []);

    await ctx.workspace.writeFile(
      'modules/gamma/src/index.ts',
      'export const gammaName = "gamma";\n',
    );

    const checks = await ctx.workspace.runChecks();

    expect(checks).toStrictEqual({
      boundaries: 'fail',
      lint: [],
      nameLeaks: 'pass',
      typecheck: 'pass',
    });
  },
);

test('it passes every check when a new feature joins the distribution, with no change to the tooling', async () => {
  const ctx = await setupTest();

  await ctx.workspace.writePackage('modules/gamma', 'feature', ['@heynixie/agent']);

  await ctx.workspace.writeFile(
    'modules/gamma/src/index.ts',
    'export const gammaName = "gamma";\n',
  );

  await ctx.workspace.writePackage('apps/nixie', 'distribution', [
    '@heynixie/agent',
    '@heynixie/store-sqlite',
    '@heynixie/alpha',
    '@heynixie/beta',
    '@heynixie/gamma',
  ]);

  const checks = await ctx.workspace.runChecks();

  expect(checks).toStrictEqual({
    boundaries: 'pass',
    lint: [],
    nameLeaks: 'pass',
    typecheck: 'pass',
  });
});

test('it fails boundaries when the distribution depends on migration', async () => {
  const ctx = await setupTest();

  await ctx.workspace.writePackage('apps/nixie', 'distribution', [
    '@heynixie/agent',
    '@heynixie/store-sqlite',
    '@heynixie/alpha',
    '@heynixie/beta',
    '@heynixie/v1-import',
  ]);

  const checks = await ctx.workspace.runChecks();

  expect(checks).toMatchObject({ boundaries: 'fail' });
});

test('it fails boundaries when the distribution imports a migration file by its path', async () => {
  const ctx = await setupTest();

  await ctx.workspace.writeFile(
    'apps/nixie/src/read-import-name.ts',
    "import { importName } from '../../../migration/v1-import/src/index.ts';\n\nexport const readImportName = () => importName;\n",
  );

  const checks = await ctx.workspace.runChecks();

  expect(checks).toMatchObject({ boundaries: 'fail' });
});

test('it fails boundaries when the web client depends on a feature', async () => {
  const ctx = await setupTest();

  await ctx.workspace.writePackage('apps/web', 'client', ['@heynixie/alpha']);

  await ctx.workspace.writeFile(
    'apps/web/src/index.ts',
    "import { alphaID } from '@heynixie/alpha';\n\nexport const webName = alphaID;\n",
  );

  const checks = await ctx.workspace.runChecks();

  expect(checks).toMatchObject({ boundaries: 'fail' });
});

test('it fails boundaries when a package has no tag', async () => {
  const ctx = await setupTest();

  await ctx.workspace.writePackage('modules/gamma', null, ['@heynixie/agent']);

  await ctx.workspace.writeFile(
    'modules/gamma/src/index.ts',
    'export const gammaName = "gamma";\n',
  );

  const checks = await ctx.workspace.runChecks();

  expect(checks).toStrictEqual({
    boundaries: 'fail',
    lint: [],
    nameLeaks: 'pass',
    typecheck: 'pass',
  });
});

test('it fails the typecheck when the distribution imports a private file of a feature', async () => {
  const ctx = await setupTest();

  await ctx.workspace.writeFile(
    'apps/nixie/src/read-alpha-secret.ts',
    "import { alphaSecret } from '@heynixie/alpha/src/alpha-secret.ts';\n\nexport function readAlphaSecret() {\n  return alphaSecret;\n}\n",
  );

  const checks = await ctx.workspace.runChecks();

  expect(checks).toMatchObject({ typecheck: 'fail' });
});

// a module also fails no-domain-io, which keeps every module free of I/O
test.each([
  {
    file: 'modules/alpha/src/open-alpha-database.ts',
    name: 'openAlphaDatabase',
    zone: 'a feature',
    lint: ['zgeoff(import-zones)', 'zgeoff(no-domain-io)'],
  },
  {
    file: 'modules/agent/src/open-agent-database.ts',
    name: 'openAgentDatabase',
    zone: 'core',
    lint: ['zgeoff(import-zones)', 'zgeoff(no-domain-io)'],
  },
  {
    file: 'apps/nixie/src/open-nixie-database.ts',
    name: 'openNixieDatabase',
    zone: 'the distribution',
    lint: ['zgeoff(import-zones)'],
  },
  {
    file: 'migration/v1-import/src/read-v1-rows.ts',
    name: 'readV1Rows',
    zone: 'migration outside the v1 reader',
    lint: ['zgeoff(import-zones)'],
  },
])('it fails lint when $zone imports bun:sqlite', async (row) => {
  const ctx = await setupTest();

  await ctx.workspace.writeFile(
    row.file,
    `import { Database } from 'bun:sqlite';\n\nexport function ${row.name}() {\n  return new Database(':memory:');\n}\n`,
  );

  const checks = await ctx.workspace.runChecks();

  expect(checks).toStrictEqual({
    boundaries: 'pass',
    lint: row.lint,
    nameLeaks: 'pass',
    typecheck: 'pass',
  });
});

test.each([
  {
    file: 'modules/storage/src/open-storage-database.ts',
    place: 'outside its test helper',
    lint: ['zgeoff(import-zones)', 'zgeoff(no-domain-io)'],
  },
  {
    file: 'modules/storage/src/test-utils/open-storage-database.ts',
    place: 'in its test helper',
    lint: [],
  },
])('it checks storage opening SQLite $place', async (row) => {
  const ctx = await setupTest();

  await ctx.workspace.writePackage('modules/storage', 'core', []);

  await ctx.workspace.writeFile(
    'modules/storage/src/index.ts',
    'export const storageName = "storage";\n',
  );

  await ctx.workspace.writeFile(
    row.file,
    "import { Database } from 'bun:sqlite';\n\nexport function openStorageDatabase() {\n  return new Database(':memory:');\n}\n",
  );

  const checks = await ctx.workspace.runChecks();

  expect(checks).toStrictEqual({
    boundaries: 'pass',
    lint: row.lint,
    nameLeaks: 'pass',
    typecheck: 'pass',
  });
});

test.each([
  {
    file: 'modules/agent/src/seal-agent.ts',
    source:
      "import { createCipheriv } from 'node:crypto';\n\nexport function sealAgent(key: Uint8Array, iv: Uint8Array) {\n  return createCipheriv('aes-256-gcm', key, iv);\n}\n",
    call: 'node:crypto',
    rule: 'zgeoff(import-zones)',
  },
  {
    file: 'modules/alpha/src/seal-alpha.ts',
    source: 'export function sealAlpha() {\n  return crypto.subtle;\n}\n',
    call: 'crypto.subtle',
    rule: 'eslint(no-restricted-properties)',
  },
  {
    file: 'migration/v1-import/src/seal-v1.ts',
    source: 'export function sealV1() {\n  return crypto.subtle;\n}\n',
    call: 'crypto.subtle in migration outside the v1 cipher',
    rule: 'eslint(no-restricted-properties)',
  },
])('it fails lint on a cipher call through $call', async (row) => {
  const ctx = await setupTest();

  await ctx.workspace.writeFile(row.file, row.source);

  const checks = await ctx.workspace.runChecks();

  expect(checks).toStrictEqual({
    boundaries: 'pass',
    lint: [row.rule],
    nameLeaks: 'pass',
    typecheck: 'pass',
  });
});

test('it fails the name check when core names a feature', async () => {
  const ctx = await setupTest();

  await ctx.workspace.writeFile(
    'modules/agent/src/index.ts',
    'export const agentName = "alpha";\n',
  );

  const checks = await ctx.workspace.runChecks();

  expect(checks).toStrictEqual({
    boundaries: 'pass',
    lint: [],
    nameLeaks: 'fail',
    typecheck: 'pass',
  });
});

test('it fails the name check when core names a service other than its own', async () => {
  const ctx = await setupTest();

  await ctx.workspace.writeFile(
    'modules/agent/src/index.ts',
    'export const agentName = "agent";\n\nexport const dueKey = "timers";\n',
  );

  const checks = await ctx.workspace.runChecks();

  expect(checks).toStrictEqual({
    boundaries: 'pass',
    lint: [],
    nameLeaks: 'fail',
    typecheck: 'pass',
  });
});

test('it fails lint when a feature names v1, and passes the same name in migration', async () => {
  const ctx = await setupTest();

  await ctx.workspace.writeFile(
    'modules/alpha/src/read-v1-name.ts',
    "export function readV1Name() {\n  return 'alpha';\n}\n",
  );

  await ctx.workspace.writeFile(
    'migration/v1-import/src/read-v1-name.ts',
    "export function readV1Name() {\n  return 'alpha';\n}\n",
  );

  const checks = await ctx.workspace.runChecks();

  expect(checks).toStrictEqual({
    boundaries: 'pass',
    lint: ['nixie(no-v1-names)'],
    nameLeaks: 'pass',
    typecheck: 'pass',
  });
});

test.each([
  {
    state: 'a module-level Map',
    file: 'libs/omega/src/index.ts',
    source: 'export const handlers = new Map<string, string>();\n',
  },
  {
    state: 'a module-level let',
    file: 'libs/omega/src/index.ts',
    source: 'let count = 0;\n\nexport function addCount() {\n  count += 1;\n\n  return count;\n}\n',
  },
  {
    state: 'a schema file',
    file: 'libs/omega/src/omega-schema.ts',
    source: 'export const omegaSchema = ["omega_items"];\n',
  },
])('it fails lint when a lib holds $state', async (row) => {
  const ctx = await setupTest();

  await ctx.workspace.writePackage('libs/omega', 'lib', []);
  await ctx.workspace.writeFile('libs/omega/src/index.ts', 'export const omegaName = "omega";\n');
  await ctx.workspace.writeFile(row.file, row.source);

  const checks = await ctx.workspace.runChecks();

  expect(checks).toStrictEqual({
    boundaries: 'pass',
    lint: ['nixie(no-lib-state)'],
    nameLeaks: 'pass',
    typecheck: 'pass',
  });
});

test.each([
  {
    choice: 'an adapter',
    boundaries: 'pass',
    file: 'apps/nixie/src/alpha/open-alpha-store.ts',
    source:
      "import { openStore } from '@heynixie/store-sqlite';\n\nexport function openAlphaStore(path: string) {\n  return openStore(path);\n}\n",
  },
  {
    choice: 'the clock',

    // boundaries fails too, because the distribution fixture doesn't list @zgeoff/std
    boundaries: 'fail',
    file: 'apps/nixie/src/alpha/read-alpha-time.ts',
    source:
      "import { systemClock } from '@zgeoff/std';\n\nexport function readAlphaTime() {\n  return systemClock.now();\n}\n",
  },
  {
    choice: 'an ID',
    boundaries: 'pass',
    file: 'apps/nixie/src/alpha/create-alpha-id.ts',
    source: 'export function createAlphaID() {\n  return crypto.randomUUID();\n}\n',
  },
  {
    choice: 'the clock through a re-export',
    boundaries: 'fail',
    file: 'apps/nixie/src/alpha/system-clock.ts',
    source: "export { systemClock } from '@zgeoff/std';\n",
  },
  {
    choice: 'the clock through a re-export of every name',
    boundaries: 'fail',
    file: 'apps/nixie/src/alpha/index.ts',
    source: "export * from '@zgeoff/std';\n",
  },
])('it fails lint when the distribution chooses $choice outside start', async (row) => {
  const ctx = await setupTest();

  await ctx.workspace.writeFile(row.file, row.source);

  const checks = await ctx.workspace.runChecks();

  expect(checks).toStrictEqual({
    boundaries: row.boundaries,
    lint: ['nixie(choose-in-start)'],
    nameLeaks: 'pass',
    typecheck: 'pass',
  });
});

test('it passes lint when the distribution chooses in start or an entry file, or only names a type', async () => {
  const ctx = await setupTest();

  await ctx.workspace.writeFile(
    'apps/nixie/src/start/open-start-store.ts',
    "import { openStore } from '@heynixie/store-sqlite';\n\nexport function openStartStore(path: string) {\n  return openStore(path);\n}\n",
  );

  await ctx.workspace.writeFile(
    'apps/nixie/src/run-nixie-command.ts',
    'export function runNixieCommand() {\n  return crypto.randomUUID();\n}\n',
  );

  await ctx.workspace.writeFile(
    'apps/nixie/src/alpha/alpha-store.ts',
    "import type { openStore } from '@heynixie/store-sqlite';\n\nexport type AlphaStore = ReturnType<typeof openStore>;\n",
  );

  const checks = await ctx.workspace.runChecks();

  expect(checks).toStrictEqual({
    boundaries: 'pass',
    lint: [],
    nameLeaks: 'pass',
    typecheck: 'pass',
  });
});

test.each([
  { module: 'onnxruntime-node', zone: 'the ONNX runtime' },
  { module: '@impz/client', zone: "imp's client" },
  { module: '@earendil-works/pi-ai', zone: 'the provider package' },
  { module: '@zgeoff/kysely-bun-sqlite', zone: 'the SQLite dialect' },
  { module: '@marcbachmann/cel-js', zone: 'the CEL library' },
])('it fails lint when a feature imports $zone', async (row) => {
  const ctx = await setupTest();

  // boundaries fails too, because alpha doesn't list the module
  await ctx.workspace.writeFile(
    'modules/alpha/src/read-outside.ts',
    `import { outside } from '${row.module}';\n\nexport function readOutside() {\n  return outside;\n}\n`,
  );

  const checks = await ctx.workspace.runChecks();

  expect(checks).toStrictEqual({
    boundaries: 'fail',
    lint: ['zgeoff(import-zones)'],
    nameLeaks: 'pass',
    typecheck: 'pass',
  });
});

test('it fails lint when production code imports a test helper, and passes the same import in a test', async () => {
  const ctx = await setupTest();

  await ctx.workspace.writeFile(
    'modules/alpha/src/test-utils/build-alpha.ts',
    'export function buildAlpha() {\n  return { alphaName: "alpha" };\n}\n',
  );

  await ctx.workspace.writeFile(
    'modules/alpha/src/read-alpha.ts',
    "import { buildAlpha } from './test-utils/build-alpha.ts';\n\nexport function readAlpha() {\n  return buildAlpha();\n}\n",
  );

  await ctx.workspace.writeFile(
    'modules/alpha/src/alpha-secret.test.ts',
    "import { expect, test } from 'bun:test';\nimport { buildAlpha } from './test-utils/build-alpha.ts';\n\ntest('it builds alpha', () => {\n  expect(buildAlpha()).toStrictEqual({ alphaName: 'alpha' });\n});\n",
  );

  const checks = await ctx.workspace.runChecks();

  expect(checks).toStrictEqual({
    boundaries: 'pass',
    lint: ['zgeoff(import-zones)'],
    nameLeaks: 'pass',
    typecheck: 'pass',
  });
});

test('it fails boundaries when a package has no description for the package map', async () => {
  const ctx = await setupTest();

  await ctx.workspace.writeFile(
    'modules/beta/package.json',
    `${JSON.stringify({ name: '@heynixie/beta', version: '0.0.0', private: true, type: 'module', exports: { '.': './src/index.ts' }, dependencies: { '@heynixie/agent': 'workspace:*' } }, null, 2)}\n`,
  );

  const checks = await ctx.workspace.runChecks();

  expect(checks).toStrictEqual({
    boundaries: 'fail',
    lint: [],
    nameLeaks: 'pass',
    typecheck: 'pass',
  });
});

test("it fails lint when production code imports another package's test-utils subpath", async () => {
  const ctx = await setupTest();

  await ctx.workspace.writeFile(
    'modules/agent/package.json',
    `${JSON.stringify({ name: '@heynixie/agent', version: '0.0.0', private: true, description: 'the agent fixture', type: 'module', exports: { '.': './src/index.ts', './test-utils': './src/test-utils/index.ts' } }, null, 2)}\n`,
  );

  await ctx.workspace.writeFile(
    'modules/agent/src/test-utils/index.ts',
    'export function buildAgent() {\n  return { agentName: "agent" };\n}\n',
  );

  await ctx.workspace.writeFile(
    'modules/alpha/src/read-agent.ts',
    "import { buildAgent } from '@heynixie/agent/test-utils';\n\nexport function readAgent() {\n  return buildAgent();\n}\n",
  );

  const checks = await ctx.workspace.runChecks();

  expect(checks).toStrictEqual({
    boundaries: 'pass',
    lint: ['zgeoff(import-zones)'],
    nameLeaks: 'pass',
    typecheck: 'pass',
  });
});
