import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  buildContentHash,
  buildDefinitionsSnapshot,
  createPathSource,
  runSeed,
} from '@heynixie/definitions';
import { buildTestTaskSeed } from '@heynixie/definitions/test-utils';
import { startTestWriter } from '@heynixie/log/test-utils';
import { buildSeedLogFields } from './build-seed-log-fields';

async function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const directory = await mkdtemp(join(tmpdir(), 'nixie-seed-log-'));

  stack.defer(() => rm(directory, { recursive: true, force: true }));

  const root = join(directory, 'definitions');

  const writer = await startTestWriter({ dataDir: directory });

  stack.defer(() => writer.stop());

  await mkdir(root);

  const deploymentKey = await crypto.subtle.generateKey({ name: 'AES-KW', length: 256 }, false, [
    'wrapKey',
    'unwrapKey',
  ]);

  return {
    root,
    write: async (path: string, contents: string | Uint8Array) => {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), contents);
    },
    runSeed: async (policy: ReturnType<Parameters<typeof runSeed>[0]['buildPolicy']>) => {
      const result = await runSeed({
        tasks: buildTestTaskSeed(),
        log: { writer, deploymentKey, projections: [] },
        source: createPathSource({ directory: root }),
        buildPolicy: () => policy,
      });

      return buildSeedLogFields(result);
    },
  };
}

test('it logs the revision, the content hash and the snapshot hash a seed put in force', async () => {
  const ctx = await setupTest();

  const policy = { rules: [{ id: 'allow-reads' }], tools: [] };

  await ctx.write('nixie.yaml', 'format: 2\n');
  await ctx.write('persona.md', '# Persona\n');

  const contentHash = buildContentHash(
    new Map([
      ['nixie.yaml', new TextEncoder().encode('format: 2\n')],
      ['persona.md', new TextEncoder().encode('# Persona\n')],
    ]),
  );

  const built = buildDefinitionsSnapshot({
    skills: [],
    conversationSkills: [],
    tasks: [],
    persona: '# Persona\n',
    prompts: {},
    policy: { ...policy, legacyRules: [] },
  });

  const fields = await ctx.runSeed(policy);

  expect(fields).toStrictEqual({
    status: 'seeded',
    inForceRevision: contentHash,
    inForceContentHash: contentHash,
    inForceSnapshotHash: built.snapshotHash,
  });
});

test('it logs the same fields for a seed of the same files', async () => {
  const ctx = await setupTest();

  await ctx.write('nixie.yaml', 'format: 2\n');
  await ctx.write('persona.md', '# Persona\n');

  const first = await ctx.runSeed({
    rules: [{ id: 'allow-reads' }],
    tools: [],
  });

  const second = await ctx.runSeed({
    rules: [{ id: 'allow-reads' }],
    tools: [],
  });

  expect(second).toStrictEqual({ ...first, status: 'unchanged' });
});

test('it logs a new revision and content hash for a changed file the seed leaves unapplied', async () => {
  const ctx = await setupTest();

  await ctx.write('nixie.yaml', 'format: 2\n');
  await ctx.write('persona.md', '# Persona\n');
  await ctx.write('rules/quiet.yaml', 'id: quiet\n');

  const first = await ctx.runSeed({
    rules: [{ id: 'allow-reads' }],
    tools: [],
  });

  await ctx.write('rules/quiet.yaml', 'id: quieter\n');

  const second = await ctx.runSeed({
    rules: [{ id: 'allow-reads' }],
    tools: [],
  });

  expect(second).toMatchObject({
    status: 'seeded',
    inForceSnapshotHash: first['inForceSnapshotHash'],
  });

  expect(second['inForceRevision']).not.toBe(first['inForceRevision']);
  expect(second['inForceContentHash']).not.toBe(first['inForceContentHash']);
});

test('it logs a new snapshot hash for a changed persona', async () => {
  const ctx = await setupTest();

  await ctx.write('nixie.yaml', 'format: 2\n');
  await ctx.write('persona.md', '# Persona\n');

  const first = await ctx.runSeed({
    rules: [{ id: 'allow-reads' }],
    tools: [],
  });

  await ctx.write('persona.md', '# Another persona\n');

  const second = await ctx.runSeed({
    rules: [{ id: 'allow-reads' }],
    tools: [],
  });

  expect(second['inForceRevision']).not.toBe(first['inForceRevision']);
  expect(second['inForceContentHash']).not.toBe(first['inForceContentHash']);
  expect(second['inForceSnapshotHash']).not.toBe(first['inForceSnapshotHash']);
});

test('it logs the error and the last good seed for a refused seed', async () => {
  const ctx = await setupTest();

  await ctx.write('nixie.yaml', 'format: 2\n');
  await ctx.write('persona.md', '# Persona\n');

  const first = await ctx.runSeed({
    rules: [{ id: 'allow-reads' }],
    tools: [],
  });

  await ctx.write('skills/notes/helper.pyc', new Uint8Array([0xff, 0xfe]));

  const fields = await ctx.runSeed({
    rules: [{ id: 'allow-reads' }],
    tools: [],
  });

  expect(fields).toStrictEqual({
    ...first,
    status: 'refused',
    error: 'DefinitionsParseError',
    message: 'skills/notes/helper.pyc: the file is not UTF-8 text',
  });
});

test('it logs the message of a refused seed whose definitions directory is not checked out yet', async () => {
  const ctx = await setupTest();

  await rm(ctx.root, { recursive: true });

  const fields = await ctx.runSeed({
    rules: [{ id: 'allow-reads' }],
    tools: [],
  });

  // Bun names the call that failed, realpath or lstat, and which it names differs by release
  const missingDirectory = new RegExp(
    `^ENOENT: no such file or directory, \\w+ '${RegExp.escape(ctx.root)}'$`,
    'u',
  );

  expect(fields).toStrictEqual({
    status: 'refused',
    inForceRevision: null,
    inForceContentHash: null,
    inForceSnapshotHash: null,
    error: 'Error',
    message: expect.stringMatching(missingDirectory),
  });
});

test('it logs no definitions in force for a refused first seed', async () => {
  const ctx = await setupTest();

  await ctx.write('nixie.yaml', 'format: 2\n');

  const fields = await ctx.runSeed({
    rules: [{ id: 'allow-reads' }],
    tools: [],
  });

  expect(fields).toStrictEqual({
    status: 'refused',
    inForceRevision: null,
    inForceContentHash: null,
    inForceSnapshotHash: null,
    error: 'DefinitionsParseError',
    message: 'persona.md: the definitions have no persona',
  });
});
