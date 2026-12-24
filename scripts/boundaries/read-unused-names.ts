import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isRecord } from '@zgeoff/std';
import type { ExportedName } from './types.ts';

// Each name that a file of the workspace exports and no product code uses, package entries included.
// A test and a test helper are no product code.
export async function readUnusedNames(root: string): Promise<ExportedName[]> {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-knip-'));

  try {
    const configPath = join(folder, 'knip.json');

    const configText = await Bun.file(join(root, 'knip.json')).text();

    const config: unknown = Bun.JSONC.parse(configText);

    // knip's production mode skips the entries of a plugin's tests. With the test helpers among
    // them, a ./test-utils entry is no user either.
    await Bun.write(
      configPath,
      JSON.stringify({
        ...(isRecord(config) ? config : {}),
        bun: { entry: ['**/*.test.{ts,tsx}', '**/test-utils/**'] },
      }),
    );

    const report = await readReport(root, configPath);

    return collectNames(report);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

async function readReport(root: string, configPath: string): Promise<unknown> {
  const knip = Bun.spawn(
    [
      'bash',
      join(import.meta.dir, '../run-knip.sh'),
      '--directory',
      root,
      '--config',
      configPath,
      '--production',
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
