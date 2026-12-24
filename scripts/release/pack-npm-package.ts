import { mkdir, readdir, symlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { isRecord } from '@zgeoff/std';
import { $ } from 'bun';
import rootPackage from '../../package.json';
import { buildNpmManifest } from './build-npm-manifest.ts';
import { collectUndeclaredImports } from './collect-undeclared-imports.ts';

interface PackOptions {
  // relative to the repo root, such as libs/contract
  readonly folder: string;
  readonly version: string;

  // an empty folder, which gets the build and the tarball
  readonly outputPath: string;

  // the release's backup image, by its version tag and digest, for the Kubernetes component
  readonly backupImage: string;
}

// The user's program brings Pulumi's own packages, because two copies of Pulumi in one program don't
// share a stack. The component works from the version its tests run on, within the same major.
const PULUMI_PEERS = {
  '@pulumi/kubernetes': `^${rootPackage.workspaces.catalog['@pulumi/kubernetes']}`,
  '@pulumi/pulumi': `^${rootPackage.workspaces.catalog['@pulumi/pulumi']}`,
};

const ROOT = join(import.meta.dir, '../..');

// Builds a package for npm and packs it, and publishes nothing. It writes only under the output
// folder. Returns the tarball's path.
export async function packNpmPackage(options: PackOptions): Promise<string> {
  const outputPath = resolve(options.outputPath);
  const packagePath = join(ROOT, options.folder);

  const source: unknown = await Bun.file(join(packagePath, 'package.json')).json();

  const isComponent = options.folder === 'deploy/pulumi-k8s';

  const manifest = buildNpmManifest({
    source,
    catalog: rootPackage.workspaces.catalog,
    peers: isComponent ? PULUMI_PEERS : {},
    folder: options.folder,
    version: options.version,
  });

  const buildPath = join(outputPath, 'package');

  await mkdir(join(buildPath, 'dist'), { recursive: true });

  await Bun.write(join(buildPath, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);

  const built = await Bun.build({
    entrypoints: [join(packagePath, 'src/index.ts')],
    outdir: join(buildPath, 'dist'),
    target: 'node',
    format: 'esm',
    packages: 'external',
    plugins: [
      {
        name: 'release-backup-image',
        setup: (build) => {
          build.onLoad({ filter: /release\/release-backup-image\.ts$/u }, () => ({
            contents: `export const RELEASE_BACKUP_IMAGE = ${JSON.stringify(options.backupImage)};`,
            loader: 'ts',
          }));
        },
      },
    ],
  });

  const code = await Promise.all(built.outputs.map((output) => output.text()));

  const declared = [manifest['dependencies'], manifest['peerDependencies']].flatMap((value) =>
    collectKeys(value),
  );

  const undeclared = collectUndeclaredImports(code.join('\n'), declared);

  if (undeclared.length > 0) {
    throw new Error(`${options.folder} imports ${undeclared.join(', ')}, and doesn't declare it`);
  }

  await writeDeclarations(options.folder, outputPath);

  await $`bun pm pack --quiet --destination ${outputPath}`.cwd(buildPath).quiet();

  const files = await readdir(outputPath);

  const tarball = files.find((file) => file.endsWith('.tgz'));

  if (tarball === undefined) {
    throw new Error(`packing ${options.folder} left no tarball in ${outputPath}`);
  }

  return join(outputPath, tarball);
}

function collectKeys(value: unknown): readonly string[] {
  return isRecord(value) ? Object.keys(value) : [];
}

// The types of a package for its users. The compiler keeps the .ts file that each import names, and a
// published package has none, so each import becomes the .js file that its declaration stands beside.
async function writeDeclarations(folder: string, outputPath: string): Promise<void> {
  const sourcePath = join(ROOT, folder, 'src');
  const distPath = join(outputPath, 'package/dist');
  const configPath = join(outputPath, 'tsconfig.json');

  const config = {
    extends: join(ROOT, 'tsconfig.base.json'),
    files: [join(sourcePath, 'index.ts')],
    compilerOptions: {
      noEmit: false,
      incremental: false,
      declaration: true,
      emitDeclarationOnly: true,
      rootDir: sourcePath,
      outDir: distPath,
    },
  };

  await Bun.write(configPath, JSON.stringify(config));

  // the compiler looks for the runtime's types beside its config
  await symlink(join(ROOT, 'node_modules'), join(outputPath, 'node_modules'));

  await $`bunx tsrs -p ${configPath}`.cwd(ROOT).quiet();

  for await (const file of new Bun.Glob('**/*.d.ts').scan({ cwd: distPath, absolute: true })) {
    const text = await Bun.file(file).text();

    await Bun.write(
      file,
      text.replaceAll(/(?<from>from |import\()'(?<path>\.[^']+)\.ts'/gu, "$<from>'$<path>.js'"),
    );
  }
}
