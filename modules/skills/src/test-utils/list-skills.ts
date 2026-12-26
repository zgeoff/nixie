import type { SkillsTest } from './types.ts';

export async function listSkills(ctx: SkillsTest) {
  const listed = await ctx.owner.act('skills.list', {});

  return listed.skills;
}
