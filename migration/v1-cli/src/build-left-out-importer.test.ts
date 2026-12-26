import { expect, onTestFinished, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runImport } from '@heynixie/v1-import';
import { createTestTarget, createV1Source } from '@heynixie/v1-import/test-utils';
import { buildV1ServerSQL } from '@heynixie/v1-mcp/test-utils';
import invariant from 'tiny-invariant';
import { buildLeftOutImporter } from './build-left-out-importer.ts';

// A v1 folder that holds the servers, and the import of it into a store of a stand-in for the
// distribution.
async function setupTest(servers: readonly string[], extraSQL: readonly string[] = []) {
  const folder = mkdtempSync(join(tmpdir(), 'v1-left-out-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const files = await createV1Source(folder, {
    deploymentKeyText: Buffer.from(new Uint8Array(32).fill(7)).toString('base64'),
    withErasure: false,
    extraSQL: [...buildV1ServerSQL(servers.map((serverID) => ({ serverID }))), ...extraSQL],
  });

  const targetKeyFile = join(folder, 'root.key');

  mkdirSync(join(folder, 'v2'));
  writeFileSync(targetKeyFile, new Uint8Array(32).fill(3), { mode: 0o600 });

  return {
    options: { ...files, targetPath: join(folder, 'v2', 'nixie.db'), targetKeyFile },
  };
}

test('it accounts for the conversation in the tasks table when the distribution leaves out tasks', async () => {
  const ctx = await setupTest(
    [],
    ['CREATE TABLE tasks (task_id TEXT)', "INSERT INTO tasks VALUES ('conversation')"],
  );

  const importer = buildLeftOutImporter(
    { name: 'tasks', tables: ['tasks'] },
    { missing: ['tasks'], held: { tasks: "task_id <> 'conversation'" } },
  );

  const outcome = await runImport(ctx.options, [importer], createTestTarget());

  invariant(outcome.kind === 'imported', () => JSON.stringify(outcome));

  const tasks = outcome.manifest.accounts.find((entry) => entry.table === 'tasks');

  expect(tasks?.account).toMatchObject({ kind: 'rows', skipped: 1 });
});

test('it refuses a source that holds rows of the area, and names each table that holds them', async () => {
  const ctx = await setupTest(['orchard']);

  const importer = buildLeftOutImporter(
    { name: 'mcp', tables: ['mcp_servers'] },
    { missing: ['mcp'], held: { phone_texts: 'TRUE' } },
  );

  const outcome = await runImport(ctx.options, [importer], createTestTarget());

  expect(outcome).toMatchObject({
    kind: 'refused',
    refusals: [
      {
        code: 'feature-left-out',
        detail:
          'your distribution has no mcp, and v1 holds rows of it in mcp_servers. Add the feature to your distribution and import again.',
      },
    ],
  });
});

test('it imports a source that holds no row of the area, and says that nothing of it came over', async () => {
  const ctx = await setupTest([]);

  const importer = buildLeftOutImporter(
    { name: 'mcp', tables: ['mcp_servers'] },
    { missing: ['mcp'], held: {} },
  );

  const outcome = await runImport(ctx.options, [importer], createTestTarget());

  invariant(outcome.kind === 'imported', () => JSON.stringify(outcome));

  expect(outcome.manifest.unseen).toStrictEqual([
    {
      importer: 'mcp',
      what: "v1's mcp",
      detail: 'your distribution has no mcp, so nothing of it came over',
    },
  ]);
});
