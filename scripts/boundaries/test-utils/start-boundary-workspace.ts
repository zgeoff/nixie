import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { isRecord } from '@zgeoff/std';
import { $ } from 'bun';

type CheckResult = 'pass' | 'fail';

interface BoundaryChecks {
  readonly boundaries: CheckResult;

  // the codes of the lint rules that fired, such as zgeoff(import-zones), each once
  readonly lint: readonly string[];
  readonly nameLeaks: CheckResult;
  readonly typecheck: CheckResult;
}

export interface BoundaryWorkspace {
  readonly root: string;
  readonly writeFile: (path: string, text: string) => Promise<void>;
  readonly writePackage: (
    folder: string,
    tag: string | null,
    dependencies: readonly string[],
  ) => Promise<void>;
  readonly runChecks: () => Promise<BoundaryChecks>;
  readonly remove: () => Promise<void>;
}

const repoRoot = join(import.meta.dir, '../../..');

// The repo's own boundary config, copied as it stands, so a proof checks the rules the repo runs.
const configFiles = [
  '.gitignore',
  'package.json',
  'bunfig.toml',
  'bun.lock',
  'turbo.json',
  '.oxlintrc.json',
  'tsconfig.base.json',
  'chex.config.ts',
  'scripts/boundaries/collect-lock-faults.ts',
  'scripts/boundaries/collect-tag-faults.ts',
  'scripts/boundaries/folder-tags.ts',
  'scripts/boundaries/pick-name-leaks.ts',
  'scripts/boundaries/read-lock-folders.ts',
  'scripts/boundaries/read-workspace-packages.ts',
  'scripts/boundaries/reserved-tags.ts',
  'scripts/boundaries/run-tag-check.ts',
  'scripts/boundaries/types.ts',
];

// A scratch copy of the workspace that holds one legal package of each kind: core, an adapter,
// two features, the distribution, the v1 import with its narrow zones, and a testbed. Each proof
// adds one violation and runs the repo's checks on it.
export async function startBoundaryWorkspace(): Promise<BoundaryWorkspace> {
  const root = await mkdtemp(join(tmpdir(), 'nixie-boundaries-'));

  await Promise.all(configFiles.map((file) => cp(join(repoRoot, file), join(root, file))));

  const workspace: BoundaryWorkspace = {
    root,
    writeFile: async (path, text) => {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), text);
    },
    writePackage: (folder, tag, dependencies) =>
      writeFixturePackage(workspace, folder, tag, dependencies),
    runChecks: () => runChecks(root),
    remove: () => rm(root, { recursive: true, force: true }),
  };

  await writeLegalPackages(workspace);

  return workspace;
}

async function writeFixturePackage(
  workspace: BoundaryWorkspace,
  folder: string,
  tag: string | null,
  dependencies: readonly string[],
): Promise<void> {
  const folderName = folder.split('/').at(-1) ?? '';
  const isTestbed = folder.startsWith('testbeds/');

  const manifest = {
    name: isTestbed ? `@heynixie/${folderName}-testbed` : `@heynixie/${folderName}`,
    version: '0.0.0',
    private: true,
    type: 'module',
    ...(isTestbed ? {} : { exports: { '.': './src/index.ts' } }),
    dependencies: Object.fromEntries(dependencies.map((name) => [name, 'workspace:*'])),
  };

  await workspace.writeFile(`${folder}/package.json`, `${JSON.stringify(manifest, null, 2)}\n`);

  await workspace.writeFile(
    `${folder}/tsconfig.json`,
    '{ "extends": "../../tsconfig.base.json", "include": ["src/**/*.ts"] }\n',
  );

  if (tag !== null) {
    await workspace.writeFile(
      `${folder}/turbo.json`,
      `{ "extends": ["//"], "tags": ["${tag}"] }\n`,
    );
  }
}

async function runChecks(root: string): Promise<BoundaryChecks> {
  await $`bun install`.cwd(root).quiet();
  await $`git init -q && git add -A`.cwd(root).quiet();

  const [boundaries, lint, nameLeaks, typecheck] = await Promise.all([
    $`bun run boundaries`.cwd(root).nothrow().quiet(),
    $`node_modules/.bin/oxlint --deny-warnings --format json`.cwd(root).nothrow().quiet(),
    $`bun run check:name-leaks`.cwd(root).nothrow().quiet(),
    $`../../node_modules/.bin/tsrs --fast --noEmit`
      .cwd(join(root, 'distributions/nixie'))
      .nothrow()
      .quiet(),
  ]);

  return {
    boundaries: toResult(boundaries.exitCode),
    lint: collectRuleCodes(lint.stdout.toString()),
    nameLeaks: toResult(nameLeaks.exitCode),
    typecheck: toResult(typecheck.exitCode),
  };
}

function toResult(exitCode: number): CheckResult {
  return exitCode === 0 ? 'pass' : 'fail';
}

function collectRuleCodes(output: string): string[] {
  const report: unknown = JSON.parse(output);

  const diagnostics =
    isRecord(report) && Array.isArray(report['diagnostics']) ? report['diagnostics'] : [];

  const codes = diagnostics.map((diagnostic: unknown) =>
    isRecord(diagnostic) ? String(diagnostic['code']) : 'unknown',
  );

  return [...new Set(codes)].toSorted();
}

async function writeLegalPackages(workspace: BoundaryWorkspace): Promise<void> {
  await workspace.writePackage('packages/core', 'core', []);
  await workspace.writeFile('packages/core/src/index.ts', 'export const coreName = "core";\n');
  await workspace.writePackage('packages/events', 'core', ['@heynixie/core']);

  await workspace.writeFile(
    'packages/events/src/index.ts',
    "import { createCipheriv } from 'node:crypto';\n\nexport function sealData(key: Uint8Array, iv: Uint8Array) {\n  return { cipher: createCipheriv('aes-256-gcm', key, iv), subtle: crypto.subtle };\n}\n",
  );

  await workspace.writePackage('packages/store-sqlite', 'adapter', ['@heynixie/core']);

  await workspace.writeFile(
    'packages/store-sqlite/src/index.ts',
    "import { Database } from 'bun:sqlite';\n\nexport function openStore(path: string) {\n  return new Database(path);\n}\n",
  );

  await workspace.writePackage('packages/alpha', 'feature', ['@heynixie/core']);

  await workspace.writeFile(
    'packages/alpha/src/index.ts',
    'export const alphaID = crypto.randomUUID();\n',
  );

  await workspace.writeFile(
    'packages/alpha/src/alpha-secret.ts',
    'export const alphaSecret = 1;\n',
  );

  await workspace.writePackage('packages/beta', 'feature', ['@heynixie/core']);
  await workspace.writeFile('packages/beta/src/index.ts', 'export const betaName = "beta";\n');

  await workspace.writePackage('distributions/nixie', 'distribution', [
    '@heynixie/core',
    '@heynixie/store-sqlite',
    '@heynixie/alpha',
    '@heynixie/beta',
  ]);

  await workspace.writeFile(
    'distributions/nixie/src/index.ts',
    "import { alphaID } from '@heynixie/alpha';\nimport { openStore } from '@heynixie/store-sqlite';\n\nexport const nixie = { alphaID, openStore };\n",
  );

  await workspace.writePackage('migration/v1-import', 'migration', [
    '@heynixie/nixie',
    '@heynixie/store-sqlite',
  ]);

  await workspace.writeFile(
    'migration/v1-import/src/index.ts',
    'export const importName = "v1";\n',
  );

  await workspace.writeFile(
    'migration/v1-import/src/source/open-v1-database.ts',
    "import { Database } from 'bun:sqlite';\n\nexport function openV1Database(path: string) {\n  return new Database(path, { readonly: true });\n}\n",
  );

  await workspace.writeFile(
    'migration/v1-import/src/source/create-sealed-opener.ts',
    'export function createSealedOpener() {\n  return crypto.subtle;\n}\n',
  );

  await workspace.writePackage('testbeds/alpha', 'testbed', [
    '@heynixie/alpha',
    '@heynixie/store-sqlite',
  ]);

  await workspace.writeFile(
    'testbeds/alpha/src/start-alpha.ts',
    "import { alphaID } from '@heynixie/alpha';\nimport { openStore } from '@heynixie/store-sqlite';\n\nexport function startAlpha() {\n  return { alphaID, store: openStore(':memory:') };\n}\n",
  );
}
