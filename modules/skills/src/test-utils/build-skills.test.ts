import { expect, test } from 'bun:test';
import { startTestDistribution } from '@heynixie/test-distribution';
import { buildSkills } from './build-skills.ts';
import { readSkill } from './read-skill.ts';
import { writeSkill } from './write-skill.ts';

function setupTest() {
  return startTestDistribution(() => ({
    features: [buildSkills({ lists: new Map([['archive', null]]) }).feature] as const,
  }));
}

test('it distinguishes an unlisted thread from a thread with no skills', async () => {
  const ctx = await setupTest();

  await writeSkill(ctx, 'you', 'index', 'Sort by author.');

  const visible = await readSkill(ctx, 'library', 'index');
  const hidden = await readSkill(ctx, 'archive', 'index');

  expect({ visible, hidden }).toStrictEqual({ visible: 'Sort by author.\n', hidden: 'not-listed' });
});
