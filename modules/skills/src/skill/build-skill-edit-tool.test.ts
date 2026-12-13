import { expect, test } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { DefinitionsInForce } from '@heynixie/definitions';
import { loadSkillVersions, readWrittenSkills } from '@heynixie/definitions';
import { startTestDefinitions } from '@heynixie/definitions/test-utils';
import { buildToolRegistry } from '@heynixie/tools/registry';
import {
  buildMockToolCall,
  buildMockToolContext,
  testToolTextValues,
} from '@heynixie/tools/test-utils';
import invariant from 'tiny-invariant';
import { buildSkillEditTool } from './build-skill-edit-tool';

async function setupTest() {
  const definitions = await startTestDefinitions();

  const root = join(definitions.root, 'skills', 'trail-guide');
  const current: { inForce: DefinitionsInForce | null } = { inForce: null };

  const runInForceSeed = async () => {
    const seeded = await definitions.seed();

    current.inForce = seeded.inForce;
  };

  const tool = buildSkillEditTool({
    log: definitions.log,
    clock: definitions.clock,
    readInForce: () => current.inForce,
    readSkillList: (run, inForce) => run.skills ?? inForce?.skills.map((entry) => entry.name) ?? [],
    runInForceSeed,
  });

  const writeSkill = async (instructions: string, section: string) => {
    await mkdir(root, { recursive: true });
    await writeFile(join(root, 'SKILL.md'), instructions);
    await writeFile(join(root, 'routes.md'), section);

    const seeded = await definitions.seed();

    current.inForce = seeded.inForce;

    const version = seeded.inForce?.skills[0]?.skillHash;

    invariant(version !== undefined);

    return version;
  };

  return { db: definitions.writer.db, writeSkill, tool };
}

test('it edits one file, keeps the others intact and returns the version it stored', async () => {
  const ctx = await setupTest();

  const instructions = '---\nname: trail-guide\ndescription: Plan a walk.\n---\nRead routes.md.\n';

  const version = await ctx.writeSkill(instructions, 'Head east, then east.');

  const tool = buildToolRegistry([ctx.tool], testToolTextValues).findTool('skill.edit');

  invariant(tool);

  const outcome = await tool.definition.run(
    buildMockToolCall({
      tool: 'skill.edit',
      input: {
        name: 'trail-guide',
        path: 'routes.md',
        version,
        changes: [{ find: 'east', replace: 'west', all: true }],
        append: ' Stop at the gate.',
      },
    }),
    buildMockToolContext(),
  );

  const [written] = await readWrittenSkills(ctx.db);

  invariant(written);
  invariant(outcome.status === 'ok');

  const stored = await loadSkillVersions(ctx.db, [written.skillHash]);

  expect(outcome.result).toStrictEqual({
    status: 'applied',
    message: 'Applied trail-guide.',
    version: written.skillHash,
  });

  expect(tool.parseOutput(outcome.result)).toStrictEqual({ isValid: true });

  expect(stored.get(written.skillHash)?.files).toStrictEqual(
    new Map([
      ['SKILL.md', instructions],
      ['routes.md', 'Head west, then west. Stop at the gate.'],
    ]),
  );
});

test('it rejects an edit of a file that changed while the request waited for approval', async () => {
  const ctx = await setupTest();

  const instructions = '---\nname: trail-guide\ndescription: Plan a walk.\n---\nTake a map.\n';

  const version = await ctx.writeSkill(instructions, 'Start at the river.');

  const input = { name: 'trail-guide', path: 'routes.md', version, append: ' Turn right.' };
  const context = buildMockToolContext();

  const refusal = await ctx.tool.clear?.(input, context);

  expect(refusal).toBeNull();

  await ctx.writeSkill(instructions, 'Start at the pond.');

  const outcome = await ctx.tool.run(buildMockToolCall({ tool: 'skill.edit', input }), {
    ...context,
    isApproved: true,
  });

  expect(outcome).toStrictEqual({
    status: 'error',
    message:
      'trail-guide changed since you read it, so nothing was written. Read it again with skill.read',
  });

  const written = await readWrittenSkills(ctx.db);

  expect(written).toStrictEqual([]);
});

test('it refuses invalid frontmatter before approval and on execution without writing', async () => {
  const ctx = await setupTest();

  const version = await ctx.writeSkill(
    '---\nname: trail-guide\ndescription: Plan a walk.\n---\nTake a map.\n',
    'Take the bridge.',
  );

  const input = { name: 'trail-guide', path: 'SKILL.md', version, body: 'No header.' };
  const context = buildMockToolContext();

  const refusal = await ctx.tool.clear?.(input, context);
  const outcome = await ctx.tool.run(buildMockToolCall({ tool: 'skill.edit', input }), context);

  invariant(typeof refusal === 'string');

  expect(refusal).toInclude('frontmatter');
  expect(outcome).toStrictEqual({ status: 'error', message: refusal });

  const written = await readWrittenSkills(ctx.db);

  expect(written).toStrictEqual([]);
});

test('it refuses to edit a skill outside the caller’s skill list even with the current version', async () => {
  const ctx = await setupTest();

  const version = await ctx.writeSkill(
    '---\nname: trail-guide\ndescription: Plan a walk.\n---\nTake a map.\n',
    'Take the bridge.',
  );

  const outcome = await ctx.tool.run(
    buildMockToolCall({
      tool: 'skill.edit',
      input: { name: 'trail-guide', version, body: 'Pack lunch.' },
    }),
    buildMockToolContext({ run: { skills: [] } }),
  );

  expect(outcome).toStrictEqual({
    status: 'error',
    message: 'The skill trail-guide is not on your skill list.',
  });

  const written = await readWrittenSkills(ctx.db);

  expect(written).toStrictEqual([]);
});
