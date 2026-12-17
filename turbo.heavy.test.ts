import { expect, onTestFinished, test } from 'bun:test';
import { startBoundaryWorkspace } from './scripts/boundaries/test-utils/start-boundary-workspace.ts';

async function setupTest() {
  const workspace = await startBoundaryWorkspace();

  onTestFinished(() => workspace.remove());

  return { workspace };
}

test('it fails boundaries when a feature depends on another feature', async () => {
  const ctx = await setupTest();

  await ctx.workspace.writePackage('modules/alpha', 'feature', [
    '@heynixie/core',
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
    '@heynixie/core',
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

  await ctx.workspace.writePackage('modules/core', 'core', ['@heynixie/storage']);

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

  await ctx.workspace.writePackage('modules/gamma', 'feature', ['@heynixie/core']);

  await ctx.workspace.writeFile(
    'modules/gamma/src/index.ts',
    'export const gammaName = "gamma";\n',
  );

  await ctx.workspace.writePackage('apps/nixie', 'distribution', [
    '@heynixie/core',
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
    '@heynixie/core',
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

test('it fails boundaries when a package depends on a testbed', async () => {
  const ctx = await setupTest();

  await ctx.workspace.writePackage('apps/nixie', 'distribution', [
    '@heynixie/core',
    '@heynixie/store-sqlite',
    '@heynixie/alpha',
    '@heynixie/beta',
    '@heynixie/alpha-testbed',
  ]);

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

  await ctx.workspace.writePackage('modules/gamma', null, ['@heynixie/core']);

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
    file: 'modules/core/src/open-core-database.ts',
    name: 'openCoreDatabase',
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
    file: 'modules/core/src/seal-core.ts',
    source:
      "import { createCipheriv } from 'node:crypto';\n\nexport function sealCore(key: Uint8Array, iv: Uint8Array) {\n  return createCipheriv('aes-256-gcm', key, iv);\n}\n",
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

  await ctx.workspace.writeFile('modules/core/src/index.ts', 'export const coreName = "alpha";\n');

  const checks = await ctx.workspace.runChecks();

  expect(checks).toStrictEqual({
    boundaries: 'pass',
    lint: [],
    nameLeaks: 'fail',
    typecheck: 'pass',
  });
});
