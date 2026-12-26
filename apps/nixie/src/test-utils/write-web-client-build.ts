import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

// The distribution serves the client's build, so the tests build it from the client's folder by path,
// with a web entry of the distribution's.
const clientFolder = join(import.meta.dir, '..', '..', '..', '..', 'apps', 'web');
const entryFolder = join(import.meta.dir, '..', '..', 'web');

// Each built file's bytes by its path under the build folder.
type ClientBuild = ReadonlyMap<string, Uint8Array>;

type WebEntry = 'main.ts' | 'test-utils/start-garden-web.tsx' | 'test-utils/start-shelf-web.tsx';

// A build runs React Compiler and takes several seconds. Every client is built while the test file
// loads, so the cost never lands on whichever test runs first.
const [client, gardenClient, shelfClient] = await Promise.all([
  createClientBuild('main.ts'),
  createClientBuild('test-utils/start-garden-web.tsx'),
  createClientBuild('test-utils/start-shelf-web.tsx'),
]);

const builds: Readonly<Record<WebEntry, ClientBuild>> = {
  'main.ts': client,
  'test-utils/start-garden-web.tsx': gardenClient,
  'test-utils/start-shelf-web.tsx': shelfClient,
};

// Writes the web client's build into a folder of its own in folder, and returns that folder. The
// client is built once per web entry and test process and kept as bytes.
export async function writeWebClientBuild(
  folder: string,
  entry: WebEntry = 'main.ts',
): Promise<string> {
  const webDir = join(folder, 'web');

  for (const [path, bytes] of builds[entry]) {
    await mkdir(dirname(join(webDir, path)), { recursive: true });
    await writeFile(join(webDir, path), bytes);
  }

  return webDir;
}

async function createClientBuild(entry: WebEntry): Promise<ClientBuild> {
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
