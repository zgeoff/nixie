import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { webBuildFolder } from '@heynixie/web';

const builds = new Map<string, string>();

// Builds the web client once per test file into a temp folder, removed when the process exits,
// and returns that folder. A build per test would spend the heavy lane's time on Vite.
export function readWebClientBuild(): string {
  const cached = builds.get('client');

  if (cached !== undefined) {
    return cached;
  }

  const outFolder = mkdtempSync(join(tmpdir(), 'web-client-build-'));

  process.once('exit', () => {
    rmSync(outFolder, { recursive: true, force: true });
  });

  const build = Bun.spawnSync(
    ['bun', 'x', 'vite', 'build', '--outDir', outFolder, '--emptyOutDir', '--logLevel', 'error'],
    { cwd: join(webBuildFolder, '..') },
  );

  if (build.exitCode !== 0) {
    throw new Error(`the web client build failed: ${build.stderr.toString()}`);
  }

  builds.set('client', outFolder);

  return outFolder;
}
