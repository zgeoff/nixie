import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { $ } from 'bun';
import { pickLintCodes } from './pick-lint-codes.ts';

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
  'scripts/oxlint/nixie-plugin.js',
];

// A scratch copy of the workspace that holds one legal package of each kind: core, an adapter,
// two features, the distribution, and the v1 import with its narrow zones. Each proof
// adds one violation and runs the repo's checks on it.
export async function startBoundaryWorkspace(): Promise<BoundaryWorkspace> {
  // Its install takes about 350 MB, which the test run's temp folder would hold in memory.
  const root = await mkdtemp('/var/tmp/nixie-boundaries-');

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

  const manifest = {
    name: `@heynixie/${folderName}`,
    version: '0.0.0',
    private: true,
    description: `the ${folderName} fixture`,
    type: 'module',
    exports: { '.': './src/index.ts' },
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
    $`../../node_modules/.bin/tsrs --fast --noEmit`.cwd(join(root, 'apps/nixie')).nothrow().quiet(),
  ]);

  return {
    boundaries: toResult(boundaries.exitCode),
    lint: pickLintCodes(lint.exitCode, lint.stdout.toString()),
    nameLeaks: toResult(nameLeaks.exitCode),
    typecheck: toResult(typecheck.exitCode),
  };
}

function toResult(exitCode: number): CheckResult {
  return exitCode === 0 ? 'pass' : 'fail';
}

async function writeLegalPackages(workspace: BoundaryWorkspace): Promise<void> {
  await workspace.writePackage('modules/agent', 'core', []);
  await workspace.writeFile('modules/agent/src/index.ts', 'export const agentName = "agent";\n');

  // the real agent package names threads, so its name-leaks exception must match a file here too
  await workspace.writeFile(
    'modules/agent/src/threads.ts',
    'export const threads: string[] = [];\n',
  );

  await workspace.writePackage('modules/events', 'core', ['@heynixie/agent']);

  await workspace.writeFile(
    'modules/events/src/index.ts',
    "import { createCipheriv } from 'node:crypto';\n\nexport function sealData(key: Uint8Array, iv: Uint8Array) {\n  return { cipher: createCipheriv('aes-256-gcm', key, iv), subtle: crypto.subtle };\n}\n",
  );

  await workspace.writePackage('adapters/store-sqlite', 'adapter', ['@heynixie/agent']);

  await workspace.writeFile(
    'adapters/store-sqlite/src/index.ts',
    "import { Database } from 'bun:sqlite';\n\nexport function openStore(path: string) {\n  return new Database(path);\n}\n",
  );

  await workspace.writePackage('modules/alpha', 'feature', ['@heynixie/agent']);

  await workspace.writeFile(
    'modules/alpha/src/index.ts',
    'export const alphaID = crypto.randomUUID();\n',
  );

  await workspace.writeFile('modules/alpha/src/alpha-secret.ts', 'export const alphaSecret = 1;\n');
  await workspace.writePackage('modules/beta', 'feature', ['@heynixie/agent']);
  await workspace.writeFile('modules/beta/src/index.ts', 'export const betaName = "beta";\n');

  await workspace.writePackage('apps/nixie', 'distribution', [
    '@heynixie/agent',
    '@heynixie/store-sqlite',
    '@heynixie/alpha',
    '@heynixie/beta',
  ]);

  // the distribution chooses its adapters in start/, the one place nixie/choose-in-start allows
  await workspace.writeFile(
    'apps/nixie/src/start/open-nixie-store.ts',
    "export { openStore as openNixieStore } from '@heynixie/store-sqlite';\n",
  );

  await workspace.writeFile(
    'apps/nixie/src/index.ts',
    "import { alphaID } from '@heynixie/alpha';\nimport { openNixieStore } from './start/open-nixie-store.ts';\n\nexport const nixie = { alphaID, openNixieStore };\n",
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
}
