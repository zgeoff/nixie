import { dirname, join } from 'node:path';

type Env = Readonly<Record<string, string | undefined>>;

// The render guest and @wringer/browser, the browser driver of `bun verify`, can each load their
// own playwright-core, and each copy launches the headless shell build its release names. An
// install through one copy's CLI leaves the other copy's build missing.
export function runHeadlessShellInstalls(root: string, env: Env): void {
  for (const cliPath of resolvePlaywrightCLIPaths(root)) {
    const result = Bun.spawnSync(['bun', cliPath, 'install', 'chromium-headless-shell'], {
      env: { ...env },
      stdin: 'ignore',
      stdout: 'inherit',
      stderr: 'inherit',
    });

    if (result.exitCode !== 0) {
      throw new Error(`${cliPath} install chromium-headless-shell exited with ${result.exitCode}`);
    }
  }
}

function resolvePlaywrightCLIPaths(root: string): string[] {
  const driverPath = Bun.resolveSync('@wringer/browser', join(root, 'verify'));

  const cliPaths = [join(root, 'guests/render'), dirname(driverPath)].map((folder) => {
    const packagePath = Bun.resolveSync('playwright-core/package.json', folder);

    return join(dirname(packagePath), 'cli.js');
  });

  return [...new Set(cliPaths)];
}

if (import.meta.main) {
  runHeadlessShellInstalls(join(import.meta.dir, '..', '..'), process.env);
}
