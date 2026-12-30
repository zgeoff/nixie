import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isRecord } from '@zgeoff/std';
import type { ExportedName } from './types.ts';

// Each name that a file of the workspace exports and that has no user in product code, or no user
// anywhere, package entries included. A test and a test helper are no product code.
export async function readUnusedNames(
  root: string,
  users: 'product' | 'anywhere',
): Promise<ExportedName[]> {
  if (users === 'anywhere') {
    const report = await readReport(root, ['--config', join(root, 'knip.json')]);

    return collectNames(report);
  }

  const folder = await mkdtemp(join(tmpdir(), 'nixie-knip-'));

  try {
    const configPath = join(folder, 'knip.json');

    const configText = await Bun.file(join(root, 'knip.json')).text();

    const config: unknown = Bun.JSONC.parse(configText);

    if (!isRecord(config)) {
      throw new TypeError('knip.json holds no object');
    }

    const workspaces = isRecord(config['workspaces']) ? config['workspaces'] : {};
    const nixie = workspaces['apps/nixie'];

    // knip discovers this command through package.json outside production mode.
    if (isRecord(nixie) && Array.isArray(nixie['entry'])) {
      const entry: readonly unknown[] = nixie['entry'];

      workspaces['apps/nixie'] = {
        ...nixie,
        entry: [...entry, 'src/schema/print-revision-lines.ts!'],
      };
    }

    // knip's production mode skips the entries of a plugin's tests. With the test helpers among
    // them, a ./test-utils entry is no user either.
    await Bun.write(
      configPath,
      JSON.stringify({
        ...config,
        bun: { entry: ['**/*.test.{ts,tsx}', '**/test-utils/**'] },
      }),
    );

    const report = await readReport(root, ['--config', configPath, '--production']);

    return collectNames(report);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

async function readReport(root: string, args: readonly string[]): Promise<unknown> {
  const knip = Bun.spawn(
    [
      'bash',
      join(import.meta.dir, '../run-knip.sh'),
      '--directory',
      root,
      ...args,
      '--include-entry-exports',
      '--include',
      'exports,types',
      '--reporter',
      'json',
      '--no-exit-code',
    ],
    { stdout: 'pipe', stderr: 'inherit' },
  );

  const [output, exitCode] = await Promise.all([new Response(knip.stdout).text(), knip.exited]);

  if (exitCode !== 0) {
    throw new Error(`knip ended with ${String(exitCode)}: ${output}`);
  }

  return JSON.parse(output);
}

function collectNames(report: unknown): ExportedName[] {
  return pickList(report, 'issues').flatMap((issue) => {
    const file = pickText(issue, 'file');

    return [...pickList(issue, 'exports'), ...pickList(issue, 'types')].map((unused) => ({
      file,
      name: pickText(unused, 'name'),
    }));
  });
}

function pickList(value: unknown, key: string): readonly unknown[] {
  const list = isRecord(value) ? value[key] : undefined;

  if (!Array.isArray(list)) {
    throw new TypeError(`knip's report has no list of ${key}`);
  }

  return list;
}

function pickText(value: unknown, key: string): string {
  const text = isRecord(value) ? value[key] : undefined;

  if (typeof text !== 'string') {
    throw new TypeError(`knip's report has an item with no ${key}`);
  }

  return text;
}
