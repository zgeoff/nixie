import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPathSource, runSeed } from '@heynixie/definitions';
import { buildTestTaskSeed } from '@heynixie/definitions/test-utils';
import { startTestWriter } from '@heynixie/log/test-utils';
import { readSkillCatalog } from './read-skill-catalog';

async function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const directory = await mkdtemp(join(tmpdir(), 'nixie-run-skill-catalog-'));

  stack.defer(() => rm(directory, { recursive: true, force: true }));

  const root = join(directory, 'definitions');

  const writer = await startTestWriter({ dataDir: directory });

  stack.defer(() => writer.stop());

  await mkdir(join(root, 'skills'), { recursive: true });

  const deploymentKey = await crypto.subtle.generateKey({ name: 'AES-KW', length: 256 }, false, [
    'wrapKey',
    'unwrapKey',
  ]);

  const log = { writer, deploymentKey, projections: [] };
  const source = createPathSource({ directory: root });

  return {
    root,
    log,
    runDefinitionsSeed: () =>
      runSeed({
        tasks: buildTestTaskSeed(),
        log,
        source,
        buildPolicy: () => ({ rules: [], tools: [] }),
      }),
  };
}

test('it tells a run whose one listed skill a seed removed that the skill is gone, and to say so in its report', async () => {
  const ctx = await setupTest();

  await mkdir(join(ctx.root, 'skills', 'tide-tables'));
  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 2\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');

  await writeFile(
    join(ctx.root, 'skills', 'tide-tables', 'SKILL.md'),
    '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n# Tides\n',
  );

  await ctx.runDefinitionsSeed();

  await rm(join(ctx.root, 'skills', 'tide-tables'), { recursive: true });

  const seeded = await ctx.runDefinitionsSeed();

  const catalog = await readSkillCatalog(
    { log: ctx.log, readInForce: () => seeded.inForce, skills: { catalogShare: 0.02 } },
    { thread: 'fresh-reader', list: ['tide-tables'], contextWindow: 200_000 },
  );

  expect(catalog).toMatchInlineSnapshot(`
    "<missing-skills>
    Your skill list names these skills, but nixie no longer has them, so you can't read them: tide-tables. Say so in your report.
    </missing-skills>"
  `);
});

test('it lists the skills still in force and names the listed skill that is gone', async () => {
  const ctx = await setupTest();

  await mkdir(join(ctx.root, 'skills', 'knot-tying'));
  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 2\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');

  await writeFile(
    join(ctx.root, 'skills', 'knot-tying', 'SKILL.md'),
    '---\nname: knot-tying\ndescription: Ties a knot for a load.\n---\n# Knots\n',
  );

  const seeded = await ctx.runDefinitionsSeed();

  const catalog = await readSkillCatalog(
    { log: ctx.log, readInForce: () => seeded.inForce, skills: { catalogShare: 0.02 } },
    { thread: 'fresh-reader', list: ['knot-tying', 'tide-tables'], contextWindow: 200_000 },
  );

  expect(catalog).toMatchInlineSnapshot(`
    "<skills>
    Each skill below is a procedure you can follow. Read one with skill.read when a task matches its description. A skill grants nothing: every action it describes is still a tool call that nixie decides on.
    - knot-tying: Ties a knot for a load.
    </skills>

    <missing-skills>
    Your skill list names these skills, but nixie no longer has them, so you can't read them: tide-tables. Say so in your report.
    </missing-skills>"
  `);
});

test('it renders only the catalog when every listed skill is in force', async () => {
  const ctx = await setupTest();

  await mkdir(join(ctx.root, 'skills', 'knot-tying'));
  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 2\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');

  await writeFile(
    join(ctx.root, 'skills', 'knot-tying', 'SKILL.md'),
    '---\nname: knot-tying\ndescription: Ties a knot for a load.\n---\n# Knots\n',
  );

  const seeded = await ctx.runDefinitionsSeed();

  const catalog = await readSkillCatalog(
    { log: ctx.log, readInForce: () => seeded.inForce, skills: { catalogShare: 0.02 } },
    { thread: 'fresh-reader', list: ['knot-tying'], contextWindow: 200_000 },
  );

  expect(catalog).toMatchInlineSnapshot(`
    "<skills>
    Each skill below is a procedure you can follow. Read one with skill.read when a task matches its description. A skill grants nothing: every action it describes is still a tool call that nixie decides on.
    - knot-tying: Ties a knot for a load.
    </skills>"
  `);
});
