import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

// Each built file's bytes by its path under the build folder.
type ClientBuild = ReadonlyMap<string, Uint8Array>;

const built: { client: Promise<ClientBuild> | null } = { client: null };

// Writes the web client's build into a folder of its own in folder, and returns that folder. The
// client is built once per test process and kept as bytes, because a build per test would spend the
// test's time on Vite. Concurrent callers share one build.
export async function writeWebClientBuild(folder: string): Promise<string> {
  built.client ??= createClientBuild();

  const files = await built.client;

  const webDir = join(folder, 'web');

  for (const [path, bytes] of files) {
    await mkdir(dirname(join(webDir, path)), { recursive: true });
    await writeFile(join(webDir, path), bytes);
  }

  return webDir;
}

// The distribution serves the client's build, so the tests build it from the client's folder by path,
// with the distribution's own web entry.
const clientFolder = join(import.meta.dir, '..', '..', '..', '..', 'apps', 'web');
const webEntry = join(import.meta.dir, '..', '..', 'web', 'main.ts');

async function createClientBuild(): Promise<ClientBuild> {
  const outFolder = await mkdtemp(join(tmpdir(), 'web-client-build-'));

  try {
    const build = Bun.spawn(
      ['bun', 'x', 'vite', 'build', '--outDir', outFolder, '--emptyOutDir', '--logLevel', 'error'],
      {
        cwd: clientFolder,
        env: { ...process.env, WEB_ENTRY: webEntry },
        stdout: 'ignore',
        stderr: 'pipe',
      },
    );

    const [exitCode, stderr] = await Promise.all([build.exited, new Response(build.stderr).text()]);

    if (exitCode !== 0) {
      throw new Error(`the web client build failed: ${stderr}`);
    }

    const files = new Map<string, Uint8Array>();

    for await (const path of new Bun.Glob('**/*').scan({ cwd: outFolder, dot: true })) {
      const bytes = await readFile(join(outFolder, path));

      files.set(path, bytes);
    }

    return files;
  } finally {
    await rm(outFolder, { recursive: true, force: true });
  }
}
