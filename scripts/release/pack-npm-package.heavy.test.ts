import { expect, onTestFinished, test } from 'bun:test';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { $ } from 'bun';
import rootPackage from '../../package.json';

// The release path builds the package in place, so each test builds a copy of it in its own temp
// folder. A parallel test of another package then never reads a package.json that the build has
// rewritten.
function setupTest(packageDir: string, name: string) {
  const repoPath = join(import.meta.dir, '../..');
  const backupDigest = `sha256:${'4'.repeat(64)}`;
  const directory = mkdtempSync(join(tmpdir(), 'nixie-pack-npm-package-'));

  onTestFinished(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  const workPath = join(directory, 'repo');
  const stubPath = join(directory, 'stub');

  mkdirSync(workPath);
  mkdirSync(join(stubPath, 'packed'), { recursive: true });

  // the files that a package's build reads from the repo root
  const rootFiles = [
    'bun.lock',
    'tsconfig.base.json',
    'nixie-test-build.d.ts',
    'bun-serve-options.d.ts',
  ];

  for (const file of rootFiles) {
    cpSync(join(repoPath, file), join(workPath, file));
  }

  // The copy holds one workspace, and bun 1.4.4 fails a pack when the root package.json lists a
  // workspace folder that is absent, so the copy's root lists only the package under test. The
  // catalog stays, because the pack resolves each catalog: version from it.
  const rootManifest = {
    ...rootPackage,
    workspaces: { ...rootPackage.workspaces, packages: [packageDir] },
  };

  writeFileSync(join(workPath, 'package.json'), `${JSON.stringify(rootManifest, null, 2)}\n`);

  cpSync(join(repoPath, packageDir), join(workPath, packageDir), {
    recursive: true,
    filter: (source) => !source.endsWith('/node_modules'),
  });

  symlinkSync(join(repoPath, 'node_modules'), join(workPath, 'node_modules'));

  symlinkSync(
    join(repoPath, packageDir, 'node_modules'),
    join(workPath, packageDir, 'node_modules'),
  );

  const packageJSONPath = join(workPath, packageDir, 'package.json');
  const packageJSON = readFileSync(packageJSONPath, 'utf8');

  const runPack = async (env: Readonly<Record<string, string>>) => {
    const result =
      await $`bash ${join(import.meta.dir, 'pack-npm-package.sh')} ${packageDir} 1.2.3 ${join(stubPath, 'packed')}`
        .cwd(workPath)
        .env({
          ...process.env,
          BACKUP_IMAGE: `ghcr.io/example/nixie-backup@${backupDigest}`,
          ...env,
        })
        .nothrow()
        .quiet();

    return {
      exitCode: result.exitCode,
      stdout: result.stdout.toString(),
      stderr: result.stderr.toString(),
      packed: readdirSync(join(stubPath, 'packed')),
      packageJSON: readFileSync(packageJSONPath, 'utf8'),
    };
  };

  // reads one file out of the tarball that the script left
  const readPacked = (tarball: string, file: string) =>
    $`tar -xzOf ${join(stubPath, 'packed', tarball)} ${file}`.text();

  return { name, packageJSON, workPath, backupDigest, runPack, readPacked };
}

test.each([
  ['libs/contract', '@heynixie/contract', 'heynixie-contract-1.2.3.tgz'],
  ['deploy/pulumi-k8s', '@heynixie/pulumi-k8s', 'heynixie-pulumi-k8s-1.2.3.tgz'],
])(
  'it packs %s twice with declarations at the release version and restores package.json',
  async (packageDir, name, tarball) => {
    const ctx = setupTest(packageDir, name);

    const result = await ctx.runPack({});

    expect(result).toStrictEqual({
      exitCode: 0,
      stdout: '',
      stderr: '',
      packed: [tarball],
      packageJSON: ctx.packageJSON,
    });

    const packed = await ctx.readPacked(tarball, 'package/package.json');
    const declarations = await ctx.readPacked(tarball, 'package/dist/index.d.ts');

    expect(JSON.parse(packed)).toStrictEqual(expect.objectContaining({ version: '1.2.3' }));
    expect(declarations).toInclude('export ');

    // The pack script removes dist. A cached declaration build can then report success
    // without writing the types back on the next pack.
    const repeated = await ctx.runPack({});

    expect(repeated).toStrictEqual(result);

    const rebuilt = await ctx.readPacked(tarball, 'package/dist/index.d.ts');

    expect(rebuilt).toBe(declarations);
  },
);

test('it builds the backup image of the release into the Kubernetes component', async () => {
  const ctx = setupTest('deploy/pulumi-k8s', '@heynixie/pulumi-k8s');
  const sourcePath = join(ctx.workPath, 'deploy/pulumi-k8s/src/release-backup-image.ts');
  const source = readFileSync(sourcePath, 'utf8');

  await ctx.runPack({});

  const built = await ctx.readPacked('heynixie-pulumi-k8s-1.2.3.tgz', 'package/dist/index.js');

  expect(built).toInclude(`ghcr.io/example/nixie-backup:1.2.3@${ctx.backupDigest}`);
  expect(readFileSync(sourcePath, 'utf8')).toBe(source);
});

test('it fails the Kubernetes component when the release names no backup image', async () => {
  const ctx = setupTest('deploy/pulumi-k8s', '@heynixie/pulumi-k8s');

  const result = await ctx.runPack({ BACKUP_IMAGE: '' });

  expect(result).toStrictEqual({
    exitCode: 1,
    stdout:
      "::error::@heynixie/pulumi-k8s needs BACKUP_IMAGE to name the release's backup image as <repository>@sha256:<digest>\n",
    stderr: '',
    packed: [],
    packageJSON: ctx.packageJSON,
  });
});
