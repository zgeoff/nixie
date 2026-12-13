import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startTestWriter } from '@heynixie/log/test-utils';
import { sql } from 'kysely';
import { createPathSource } from '../definition/create-path-source';
import { runSeed } from '../rule/run-seed';
import { buildTestTaskSeed } from '../test-utils/build-test-task-seed';
import { readSkillCoveredTools } from './read-skill-covered-tools';

async function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const directory = await mkdtemp(join(tmpdir(), 'nixie-skill-covered-tools-'));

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
    writer,
    log: { writer, deploymentKey, projections: [] },
    source: createPathSource({ directory: root }),
  };
}

test('it reads the tools a seeded skill covers by its content hash, and nothing for an unknown hash', async () => {
  const ctx = await setupTest();

  const skill =
    '---\nname: tide-tables\ndescription: Reads a tide table.\ncovered-tools:\n  - web.fetch\n---\n# Tides\n';

  await mkdir(join(ctx.root, 'skills', 'tide-tables'), { recursive: true });
  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 2\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');
  await writeFile(join(ctx.root, 'skills', 'tide-tables', 'SKILL.md'), skill);

  const seeded = await runSeed({
    tasks: buildTestTaskSeed(),
    log: ctx.log,
    source: ctx.source,
    buildPolicy: () => ({ rules: [], tools: [] }),
  });

  const skillHash = seeded.inForce?.skills.at(0)?.skillHash ?? '';

  const covered = await readSkillCoveredTools(ctx.writer.db, [skillHash, 'f'.repeat(64)]);

  expect(covered).toStrictEqual(new Map([[skillHash, ['web.fetch']]]));
});

test.each([
  [
    'a SKILL.md that lists covered tools',
    '---\nname: tide-tables\ndescription: Reads a tide table.\ncovered-tools:\n  - web.fetch\n---\n',
    ['web.fetch'],
  ],
  [
    'a SKILL.md that fails the frontmatter checks of today',
    '---\nname: tide-tables\ndescription: Reads a tide table.\ncovered-tools: web.fetch\n---\n',
    [],
  ],
])(
  'it reads the covered tools of a version stored before skills could cover tools, from %s',
  async (_label, instructions, expected) => {
    const ctx = await setupTest();

    await sql`insert into skill_versions (skill_hash, name, frontmatter, files) values (
      ${'a'.repeat(64)},
      'tide-tables',
      '{"name":"tide-tables","description":"Reads a tide table.","license":null,"compatibility":null,"allowedTools":null,"metadata":{}}',
      ${JSON.stringify({ 'SKILL.md': instructions })}
    )`.execute(ctx.writer.db);

    const covered = await readSkillCoveredTools(ctx.writer.db, ['a'.repeat(64)]);

    expect(covered).toStrictEqual(new Map([['a'.repeat(64), expected]]));
  },
);
