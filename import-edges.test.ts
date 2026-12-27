import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { readOxcParser } from '@zgeoff/chex/src/test-layout/read-oxc-parser.ts';
import { $ } from 'bun';
import { readImportZones } from './scripts/boundaries/read-import-zones.ts';
import { reservedKinds } from './scripts/boundaries/reserved-kinds.ts';
import { collectRuleReports } from './scripts/oxlint/test-utils/collect-rule-reports.ts';
import { readImportZonesRule } from './scripts/oxlint/test-utils/read-import-zones-rule.ts';

async function setupTest() {
  const root = import.meta.dir;
  const rule = readImportZonesRule();

  const [options, parser] = await Promise.all([readImportZones(root), readOxcParser()]);

  return {
    // The name of each entry of the rule's options that refuses the file.
    collectNames: (file: string, source: string) =>
      collectRuleReports(parser, rule, { path: join(root, file), source, options }).map(
        (report) => report.data?.['rule'],
      ),

    // Each folder that a zone of named packages holds.
    readFolders: (zone: string) =>
      (options.zones[zone] ?? [])
        .flatMap((glob) => $.braces(glob))
        .filter((glob) => !glob.endsWith('/**')),

    readFiles: async (group: string, part: number, parts: number) => {
      const listed = await $`git ls-files ${group}`.cwd(root).text();

      // lint skips the v1 recorder, which runs only inside a v1 checkout
      const paths = listed
        .split('\n')
        .filter((path) => /\.tsx?$/u.test(path) && !path.includes('/recorder/'))
        .filter((_path, index) => index % parts === part - 1);

      return Promise.all(
        paths.map(async (path) => ({ path, source: await Bun.file(join(root, path)).text() })),
      );
    },
  };
}

// Parsing leaves much garbage, which counts as a test's memory until Bun collects it. So a test takes
// one part of a large folder.
test.each(
  [
    { group: 'modules', parts: 10 },
    { group: 'libs', parts: 1 },
    { group: 'adapters', parts: 2 },
    { group: 'apps', parts: 4 },
    { group: 'migration', parts: 2 },
    { group: 'verify', parts: 1 },
    { group: 'deploy', parts: 1 },
    { group: 'testing', parts: 1 },
  ].flatMap((folder) =>
    Array.from({ length: folder.parts }, (_part, index) => ({ ...folder, part: index + 1 })),
  ),
)('it refuses no import in $group, part $part of $parts', async (row) => {
  const ctx = await setupTest();
  const files = await ctx.readFiles(row.group, row.part, row.parts);

  expect({
    isFull: files.length > 0,
    refused: files.flatMap((file) =>
      ctx.collectNames(file.path, file.source).map((name) => `${name}: ${file.path}`),
    ),
  }).toStrictEqual({ isFull: true, refused: [] });
});

test.each<{ from: string; specifier: string; names: string[] }>([
  {
    from: 'migration/v1-comparison/src/a.ts',
    specifier: 'node:crypto',
    names: ['cipher'],
  },
  {
    from: 'migration/v1-comparison/src/a.ts',
    specifier: '@heynixie/store-sqlite',
    names: ['test-store'],
  },
  {
    from: 'migration/v1-comparison/src/test-utils/other.ts',
    specifier: 'bun:sqlite',
    names: ['sqlite'],
  },
  { from: 'modules/memory/src/a.ts', specifier: '@heynixie/rules', names: ['module'] },
  { from: 'modules/memory/src/a.ts', specifier: '@heynixie/network', names: ['module'] },
  {
    from: 'modules/memory/src/test-utils/a.ts',
    specifier: '@heynixie/store-sqlite',
    names: ['test-store', 'module'],
  },
  { from: 'modules/unheard-of/src/a.ts', specifier: '@heynixie/rules', names: ['module'] },
  { from: 'modules/unheard-of/src/a.ts', specifier: '@heynixie/kernel', names: [] },
  { from: 'apps/nixie/src/a.ts', specifier: '@heynixie/memory', names: [] },
  { from: 'modules/timers/src/a.ts', specifier: '@heynixie/search', names: ['core-service'] },
  {
    from: 'modules/timers/src/a.ts',
    specifier: '@heynixie/rules',
    names: ['module', 'core-service'],
  },
  { from: 'modules/http-surface/src/a.ts', specifier: '@heynixie/files', names: ['core-service'] },
  {
    from: 'modules/http-surface/src/a.ts',
    specifier: '@heynixie/devices',
    names: ['core-service'],
  },
  { from: 'modules/devices/src/a.ts', specifier: '@heynixie/secrets', names: ['core-service'] },
  { from: 'modules/devices/src/a.ts', specifier: '@heynixie/kernel', names: [] },
  { from: 'modules/http-surface/src/a.ts', specifier: '@heynixie/kernel', names: [] },
  { from: 'modules/kernel/src/a.ts', specifier: '@heynixie/timers', names: ['kernel'] },
  { from: 'modules/events/src/a.ts', specifier: '@heynixie/kernel', names: ['events'] },
  { from: 'modules/storage/src/a.ts', specifier: '@heynixie/events', names: ['storage'] },
  { from: 'modules/storage/src/a.ts', specifier: '@heynixie/rules', names: ['module', 'storage'] },
  { from: 'modules/threads/src/a.ts', specifier: '@heynixie/search', names: [] },
  { from: 'modules/threads/src/a.ts', specifier: '@heynixie/timers', names: ['threads'] },
  { from: 'modules/threads/src/a.test.ts', specifier: '@heynixie/timers', names: [] },
  { from: 'modules/threads/src/a.test.tsx', specifier: '@heynixie/timers', names: [] },
  { from: 'modules/threads/src/a.test.ts', specifier: '@heynixie/files', names: ['threads-tests'] },
  { from: 'modules/agent/src/a.ts', specifier: '@heynixie/threads', names: [] },
  { from: 'modules/agent/src/a.ts', specifier: '@heynixie/timers', names: ['agent'] },
  { from: 'modules/tool-surface/src/a.ts', specifier: '@heynixie/agent', names: [] },
  { from: 'modules/tool-surface/src/a.ts', specifier: '@heynixie/files', names: ['tool-surface'] },
  {
    from: 'modules/tool-surface/src/a.ts',
    specifier: '@heynixie/rules',
    names: ['module', 'tool-surface'],
  },
  {
    from: 'modules/agent/src/a.ts',
    specifier: '@heynixie/tool-surface',
    names: ['agent'],
  },
  {
    from: 'modules/threads/src/a.ts',
    specifier: '@heynixie/agent',
    names: ['threads', 'threads-tests'],
  },
  { from: 'libs/wire/src/a.ts', specifier: '@heynixie/kernel', names: ['lib'] },
  {
    from: 'adapters/network/src/a.ts',
    specifier: '@heynixie/store-sqlite',
    names: ['test-store', 'adapter'],
  },
  { from: 'adapters/network/src/a.ts', specifier: '@heynixie/rules', names: ['adapter'] },
  { from: 'apps/web/src/a.ts', specifier: '@heynixie/rules', names: ['client'] },
  { from: 'apps/web/src/a.ts', specifier: '@heynixie/contract', names: [] },
  { from: 'apps/backup-job/src/a.ts', specifier: '@heynixie/backup-set', names: [] },
  { from: 'apps/backup-job/src/a.ts', specifier: '@heynixie/backups', names: ['backup-job'] },
  { from: 'apps/backup-job/src/a.ts', specifier: '@heynixie/kernel', names: ['backup-job'] },
  { from: 'testing/distribution/src/a.ts', specifier: '@heynixie/kernel', names: [] },
  { from: 'testing/distribution/src/a.ts', specifier: '@heynixie/wire', names: [] },
  { from: 'testing/distribution/src/a.ts', specifier: '@heynixie/agent/test-utils', names: [] },
  { from: 'testing/distribution/src/a.ts', specifier: '@heynixie/store-sqlite', names: [] },
  { from: 'testing/distribution/src/a.ts', specifier: '@heynixie/memory', names: ['testing'] },
  { from: 'testing/distribution/src/a.ts', specifier: '@heynixie/network', names: ['testing'] },
  { from: 'testing/distribution/src/a.ts', specifier: '@heynixie/nixie', names: ['testing'] },
  {
    from: 'testing/distribution/src/a.ts',
    specifier: '../../../modules/kernel/src/index.ts',
    names: ['by-path'],
  },
  {
    from: 'modules/memory/src/a.ts',
    specifier: '@heynixie/test-distribution',
    names: ['test-only'],
  },
  { from: 'modules/memory/src/a.test.ts', specifier: '@heynixie/test-distribution', names: [] },
  {
    from: 'modules/kernel/src/a.test.ts',
    specifier: '@heynixie/test-distribution',
    names: ['kernel'],
  },
  {
    from: 'modules/threads/src/a.test.ts',
    specifier: '@heynixie/test-distribution',
    names: ['threads-tests'],
  },
  {
    from: 'modules/timers/src/a.test.ts',
    specifier: '@heynixie/test-distribution',
    names: ['core-service'],
  },
  {
    from: 'libs/wire/src/a.test.ts',
    specifier: '@heynixie/test-distribution',
    names: ['lib'],
  },
  {
    from: 'adapters/network/src/a.test.ts',
    specifier: '@heynixie/test-distribution',
    names: ['adapter'],
  },
  {
    from: 'apps/nixie/src/a.ts',
    specifier: '@heynixie/test-distribution',
    names: ['test-only', 'distribution'],
  },
  {
    from: 'modules/memory/src/a.test.ts',
    specifier: '@heynixie/nixie',
    names: ['feature-distribution', 'module'],
  },
  { from: 'apps/nixie/src/a.ts', specifier: '@heynixie/backup-job', names: ['distribution'] },
  { from: 'apps/nixie/src/a.ts', specifier: '@heynixie/v1-comparison', names: ['distribution'] },
  { from: 'apps/nixie/src/a.ts', specifier: '@heynixie/web', names: ['distribution'] },
  { from: 'apps/nixie/web/a.ts', specifier: '@heynixie/web', names: [] },
  { from: 'apps/nixie/web/a.ts', specifier: './web-modules.ts', names: [] },
  { from: 'apps/nixie/web/a.ts', specifier: '@heynixie/rules', names: ['web-entry'] },
  { from: 'apps/nixie/web/a.ts', specifier: '../src/index.ts', names: ['web-entry'] },
  { from: 'apps/nixie/web/a.test.tsx', specifier: '../src/index.ts', names: [] },
  {
    from: 'migration/v1-comparison/src/a.ts',
    specifier: '../../../apps/nixie/web/main.ts',
    names: ['by-path'],
  },
  { from: 'apps/web/src/a.ts', specifier: '@heynixie/nixie', names: ['client'] },
  { from: 'migration/v1-comparison/src/a.ts', specifier: '@heynixie/web', names: ['migration'] },
  { from: 'verify/src/verify/a.ts', specifier: '@heynixie/rules', names: ['verify'] },
  { from: 'verify/src/verify/a.ts', specifier: '@heynixie/nixie', names: ['verify'] },
  { from: 'verify/src/verify/a.ts', specifier: '@heynixie/google', names: ['verify'] },
  { from: 'verify/src/verify/a.ts', specifier: '@heynixie/google/test-utils', names: ['verify'] },
  {
    from: 'verify/src/verify/a.ts',
    specifier: '@heynixie/google/test-utils/stand-in-google',
    names: [],
  },
  {
    from: 'modules/google/src/a.ts',
    specifier: '@heynixie/google/test-utils/stand-in-google',
    names: ['test-utils'],
  },
  { from: 'verify/src/verify/a.ts', specifier: '@heynixie/contract', names: [] },
  {
    from: 'verify/src/verify/a.ts',
    specifier: '@heynixie/model-provider/test-utils',
    names: [],
  },
  { from: 'verify/src/verify/a.ts', specifier: './verify.ts', names: [] },
  { from: 'deploy/pulumi-k8s/src/a.ts', specifier: '@heynixie/kernel', names: ['deployment'] },
  { from: 'deploy/pulumi-k8s/src/a.ts', specifier: '@heynixie/contract', names: ['deployment'] },
  { from: 'deploy/pulumi-k8s/src/a.ts', specifier: './create-nixie.ts', names: [] },
  { from: 'deploy/pulumi-k8s/src/a.ts', specifier: '@pulumi/kubernetes', names: [] },
  { from: 'apps/nixie/src/a.ts', specifier: '@pulumi/pulumi', names: ['pulumi'] },
  { from: 'verify/src/verify/a.ts', specifier: '@pulumi/kubernetes', names: ['pulumi'] },
  { from: 'scripts/release/a.ts', specifier: '@pulumi/pulumi/automation', names: ['pulumi'] },
  {
    from: 'verify/src/verify/a.ts',
    specifier: '../../../libs/contract/src/index.ts',
    names: ['by-path'],
  },
  {
    from: 'apps/nixie/src/a.ts',
    specifier: '../../../modules/rules/src/index.ts',
    names: ['by-path'],
  },
  {
    from: 'apps/nixie/src/a.ts',
    specifier: '../../../migration/v1-comparison/src/index.ts',
    names: ['distribution', 'by-path'],
  },
  { from: 'adapters/coding-atc/src/a.ts', specifier: '@atcx/client/gateway', names: [] },
  { from: 'modules/coding/src/a.ts', specifier: '@atcx/client/gateway', names: ['atc-client'] },
  { from: 'verify/src/verify/a.ts', specifier: '@atcx/contract', names: ['atc-client'] },
  { from: 'apps/nixie/src/a.ts', specifier: '@heynixie/small', names: ['distribution'] },
  { from: 'apps/nixie/src/a.ts', specifier: './run-nixie-command.ts', names: [] },
  { from: 'apps/small/src/a.ts', specifier: '@heynixie/nixie', names: ['distribution'] },
  { from: 'apps/small/src/a.test.ts', specifier: '@heynixie/nixie', names: ['distribution'] },
  { from: 'apps/small/src/a.ts', specifier: '@heynixie/devices', names: [] },
  {
    from: 'modules/memory/src/a.ts',
    specifier: '@heynixie/agent/test-utils',
    names: ['test-utils'],
  },
  {
    from: 'modules/memory/src/a.ts',
    specifier: '@heynixie/contract/test-utils',
    names: ['test-utils'],
  },
  {
    from: 'modules/memory/src/a.ts',
    specifier: './test-utils/build-letters.ts',
    names: ['test-utils'],
  },
  { from: 'modules/memory/src/a.test.ts', specifier: '@heynixie/agent/test-utils', names: [] },
  {
    from: 'modules/memory/src/a.ts',
    specifier: '@heynixie/rules/private-file',
    names: ['unresolved'],
  },
  { from: 'modules/secrets/src/scan/a.ts', specifier: 're2js', names: [] },
  { from: 'modules/secrets/src/fetch/a.ts', specifier: 're2js', names: ['key-shapes'] },
  { from: 'modules/vault/src/lock/cipher/a.ts', specifier: 'node:crypto', names: [] },
  { from: 'modules/vault/src/lock/a.ts', specifier: 'node:crypto', names: ['cipher'] },
  { from: 'modules/secrets/src/key-holder/seal-value.ts', specifier: 'node:crypto', names: [] },
  { from: 'modules/secrets/src/key-holder/a.ts', specifier: 'node:crypto', names: ['cipher'] },
  { from: 'modules/secrets/src/made/a.ts', specifier: 'node:crypto', names: [] },
  { from: 'modules/secrets/src/service/a.ts', specifier: 'node:crypto', names: ['cipher'] },
  { from: 'modules/notifications/src/push/cipher/a.ts', specifier: 'node:crypto', names: [] },
  { from: 'modules/notifications/src/push/a.ts', specifier: 'node:crypto', names: ['cipher'] },
  { from: 'modules/devices/src/webauthn/a.ts', specifier: '@simplewebauthn/server', names: [] },
  {
    from: 'modules/http-surface/src/a.ts',
    specifier: '@simplewebauthn/server',
    names: ['passkey-check'],
  },
  { from: 'apps/web/src/system/a.ts', specifier: '@simplewebauthn/browser', names: [] },
  {
    from: 'libs/contract/src/a.ts',
    specifier: '@simplewebauthn/browser',
    names: ['passkey-browser'],
  },
  { from: 'apps/web/src/features/computer/a.ts', specifier: '@novnc/novnc', names: [] },
  { from: 'modules/computer/src/watch/a.ts', specifier: '@novnc/novnc', names: ['screen-viewer'] },
  { from: 'adapters/computer-guest/src/a.ts', specifier: '@novnc/novnc', names: ['screen-viewer'] },
  { from: 'libs/script-replay/src/a.ts', specifier: 'quickjs-wasi', names: [] },
  {
    from: 'modules/script-surface/src/a.ts',
    specifier: 'quickjs-wasi',
    names: ['script-engine'],
  },
  { from: 'libs/script-replay/src/check/a.ts', specifier: 'oxc-parser', names: [] },
  {
    from: 'modules/script-surface/src/a.ts',
    specifier: '@heynixie/script-replay/pick-used-functions',
    names: ['script-check'],
  },
  {
    from: 'adapters/script-process/src/check/a.ts',
    specifier: '@heynixie/script-replay/pick-used-functions',
    names: [],
  },
  { from: 'modules/rules/src/a.ts', specifier: 'oxc-parser', names: ['script-syntax'] },
  {
    from: 'modules/script-surface/src/a.ts',
    specifier: '@heynixie/tool-surface',
    names: ['script-surface'],
  },
  {
    from: 'modules/tool-surface/src/a.ts',
    specifier: '@heynixie/script-surface',
    names: ['module', 'tool-surface'],
  },
  { from: 'apps/unheard-of/src/a.ts', specifier: '@heynixie/kernel', names: ['unzoned'] },
])('it answers $names for an import of $specifier in $from', async (row) => {
  const ctx = await setupTest();

  expect(ctx.collectNames(row.from, `import '${row.specifier}';\n`)).toStrictEqual(row.names);
});

test('it holds the same packages in the core zone as the list of package kinds', async () => {
  const ctx = await setupTest();

  const core = Object.keys(reservedKinds).filter((folder) => reservedKinds[folder] === 'core');

  expect(ctx.readFolders('core').toSorted()).toStrictEqual(core.toSorted());
});

test('it gives each core package one tier inside core', async () => {
  const ctx = await setupTest();

  const tiers = ['storage', 'events', 'kernel', 'core-service', 'threads', 'agent', 'tool-surface'];

  expect(tiers.flatMap((tier) => ctx.readFolders(tier)).toSorted()).toStrictEqual(
    ctx.readFolders('core').toSorted(),
  );
});
