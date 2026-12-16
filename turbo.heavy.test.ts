import { expect, onTestFinished, test } from 'bun:test';
import { startBoundaryWorkspace } from './scripts/boundaries/test-utils/start-boundary-workspace.ts';

async function setupTest() {
  const workspace = await startBoundaryWorkspace();

  onTestFinished(() => workspace.remove());

  return { workspace };
}

test('it fails boundaries when a feature depends on another feature', async () => {
  const ctx = await setupTest();

  await ctx.workspace.writePackage('packages/alpha', 'feature', [
    '@heynixie/core',
    '@heynixie/beta',
  ]);

  await ctx.workspace.writeFile(
    'packages/alpha/src/index.ts',
    "import { betaName } from '@heynixie/beta';\n\nexport const alphaID = betaName;\n",
  );

  const checks = await ctx.workspace.runChecks();

  expect(checks).toMatchObject({ boundaries: 'fail' });
});

test('it fails boundaries when a feature lists the SQLite store, even for a test helper', async () => {
  const ctx = await setupTest();

  await ctx.workspace.writePackage('packages/alpha', 'feature', [
    '@heynixie/core',
    '@heynixie/store-sqlite',
  ]);

  await ctx.workspace.writeFile(
    'packages/alpha/src/test-utils/open-test-store.ts',
    "export { openStore as openTestStore } from '@heynixie/store-sqlite';\n",
  );

  const checks = await ctx.workspace.runChecks();

  expect(checks).toStrictEqual({
    boundaries: 'fail',
    lint: 'fail',
    nameLeaks: 'pass',
    typecheck: 'pass',
  });
});

test('it fails boundaries when core reaches a feature through a library', async () => {
  const ctx = await setupTest();

  await ctx.workspace.writePackage('packages/text', 'lib', ['@heynixie/beta']);
  await ctx.workspace.writeFile('packages/text/src/index.ts', 'export const textName = "text";\n');
  await ctx.workspace.writePackage('packages/core', 'core', ['@heynixie/text']);

  const checks = await ctx.workspace.runChecks();

  expect(checks).toStrictEqual({
    boundaries: 'fail',
    lint: 'pass',
    nameLeaks: 'pass',
    typecheck: 'pass',
  });
});

test('it fails boundaries when the distribution depends on migration', async () => {
  const ctx = await setupTest();

  await ctx.workspace.writePackage('distributions/nixie', 'distribution', [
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
    'distributions/nixie/src/read-import-name.ts',
    "import { importName } from '../../../migration/v1-import/src/index.ts';\n\nexport const readImportName = () => importName;\n",
  );

  const checks = await ctx.workspace.runChecks();

  expect(checks).toMatchObject({ boundaries: 'fail' });
});

test('it fails boundaries when a package depends on a testbed', async () => {
  const ctx = await setupTest();

  await ctx.workspace.writePackage('distributions/nixie', 'distribution', [
    '@heynixie/core',
    '@heynixie/store-sqlite',
    '@heynixie/alpha',
    '@heynixie/beta',
    '@heynixie/alpha-testbed',
  ]);

  const checks = await ctx.workspace.runChecks();

  expect(checks).toMatchObject({ boundaries: 'fail' });
});

test('it fails boundaries when a package has no tag', async () => {
  const ctx = await setupTest();

  await ctx.workspace.writePackage('packages/gamma', null, ['@heynixie/core']);

  await ctx.workspace.writeFile(
    'packages/gamma/src/index.ts',
    'export const gammaName = "gamma";\n',
  );

  const checks = await ctx.workspace.runChecks();

  expect(checks).toStrictEqual({
    boundaries: 'fail',
    lint: 'pass',
    nameLeaks: 'pass',
    typecheck: 'pass',
  });
});

test('it fails the typecheck when the distribution imports a private file of a feature', async () => {
  const ctx = await setupTest();

  await ctx.workspace.writeFile(
    'distributions/nixie/src/read-alpha-secret.ts',
    "import { alphaSecret } from '@heynixie/alpha/src/alpha-secret.ts';\n\nexport function readAlphaSecret() {\n  return alphaSecret;\n}\n",
  );

  const checks = await ctx.workspace.runChecks();

  expect(checks).toMatchObject({ typecheck: 'fail' });
});

test.each([
  {
    file: 'packages/alpha/src/open-alpha-database.ts',
    name: 'openAlphaDatabase',
    zone: 'a feature',
  },
  { file: 'packages/core/src/open-core-database.ts', name: 'openCoreDatabase', zone: 'core' },
  {
    file: 'distributions/nixie/src/open-nixie-database.ts',
    name: 'openNixieDatabase',
    zone: 'the distribution',
  },
  {
    file: 'migration/v1-import/src/read-v1-rows.ts',
    name: 'readV1Rows',
    zone: 'migration outside the v1 reader',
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
    lint: 'fail',
    nameLeaks: 'pass',
    typecheck: 'pass',
  });
});

test.each([
  {
    file: 'packages/core/src/seal-core.ts',
    source:
      "import { createCipheriv } from 'node:crypto';\n\nexport const sealCore = createCipheriv;\n",
    call: 'node:crypto',
  },
  {
    file: 'packages/alpha/src/seal-alpha.ts',
    source: 'export function sealAlpha() {\n  return crypto.subtle;\n}\n',
    call: 'crypto.subtle',
  },
  {
    file: 'migration/v1-import/src/seal-v1.ts',
    source: 'export function sealV1() {\n  return crypto.subtle;\n}\n',
    call: 'crypto.subtle in migration outside the v1 cipher',
  },
])('it fails lint on a cipher call through $call', async (row) => {
  const ctx = await setupTest();

  await ctx.workspace.writeFile(row.file, row.source);

  const checks = await ctx.workspace.runChecks();

  expect(checks).toMatchObject({ lint: 'fail' });
});

test('it fails the name check when core names a feature', async () => {
  const ctx = await setupTest();

  await ctx.workspace.writeFile('packages/core/src/index.ts', 'export const coreName = "alpha";\n');

  const checks = await ctx.workspace.runChecks();

  expect(checks).toStrictEqual({
    boundaries: 'pass',
    lint: 'pass',
    nameLeaks: 'fail',
    typecheck: 'pass',
  });
});
