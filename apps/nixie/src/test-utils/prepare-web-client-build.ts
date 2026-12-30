import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

type WebEntry = 'main.ts' | 'test-utils/start-garden-web.tsx' | 'test-utils/start-shelf-web.tsx';

let lastBuild: Promise<ClientBuild> | undefined;

// Await the build before the tests start because React Compiler can take longer than a test's limit.
export async function prepareWebClientBuild(
  entry: WebEntry,
): Promise<(folder: string) => Promise<string>> {
  const build = createClientBuild(entry, lastBuild);

  lastBuild = build;

  const files = await build;

  return async function writeWebClientBuild(folder: string): Promise<string> {
    const webDir = join(folder, 'web');

    for (const [path, bytes] of files) {
      await mkdir(dirname(join(webDir, path)), { recursive: true });
      await writeFile(join(webDir, path), bytes);
    }

    return webDir;
  };
}

// Each built file's bytes by its path under the build folder.
type ClientBuild = ReadonlyMap<string, Uint8Array>;

async function createClientBuild(
  entry: WebEntry,
  earlierBuild: Promise<ClientBuild> | undefined,
): Promise<ClientBuild> {
  // Run one compiler at a time to stay within the worker's memory budget.
  await earlierBuild;

  const clientFolder = join(import.meta.dir, '..', '..', '..', '..', 'apps', 'web');
  const entryFolder = join(import.meta.dir, '..', '..', 'web');

  const outFolder = await mkdtemp(join(tmpdir(), `web-client-build-${String(process.pid)}-`));

  try {
    const build = Bun.spawn(
      [
        'bun',
        'x',
        'vite',
        'build',
        '--outDir',
        outFolder,
        '--emptyOutDir',
        '--logLevel',
        'error',

        // Vite allows one build per project at a time, and each of these has a folder of its own.
        '--bypass-lock',
      ],
      {
        cwd: clientFolder,
        env: { ...process.env, WEB_ENTRY: join(entryFolder, entry) },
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
