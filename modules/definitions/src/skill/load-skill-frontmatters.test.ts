import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startTestWriter } from '@heynixie/log/test-utils';
import { sql } from 'kysely';
import { loadSkillFrontmatters } from './load-skill-frontmatters';

async function setupTest() {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-skill-frontmatters-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  const writer = await startTestWriter({ dataDir: directory });

  onTestFinished(() => writer.stop());

  return { writer };
}

// A version stored by a release before the tools field has no tools key, and only a direct row
// write can make one now.
test('it reads a version stored before the tools field existed with an empty tools list', async () => {
  const ctx = await setupTest();

  await sql`insert into skill_versions (skill_hash, name, frontmatter, files) values (
    ${'a'.repeat(64)},
    'tide-tables',
    '{"name":"tide-tables","description":"Reads a tide table.","license":null,"compatibility":null,"allowedTools":null,"metadata":{}}',
    '{"SKILL.md":"# Tides"}'
  )`.execute(ctx.writer.db);

  const frontmatters = await loadSkillFrontmatters(ctx.writer.db, ['a'.repeat(64), 'f'.repeat(64)]);

  expect(frontmatters).toStrictEqual(
    new Map([
      [
        'a'.repeat(64),
        {
          name: 'tide-tables',
          description: 'Reads a tide table.',
          license: null,
          compatibility: null,
          allowedTools: null,
          metadata: {},
          tools: [],
        },
      ],
    ]),
  );
});

test('it reads no frontmatter for no hashes', async () => {
  const ctx = await setupTest();
  const frontmatters = await loadSkillFrontmatters(ctx.writer.db, []);

  expect(frontmatters).toStrictEqual(new Map());
});
