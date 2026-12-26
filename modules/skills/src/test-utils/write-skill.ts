import { listSkills } from './list-skills.ts';
import { openThread } from './open-thread.ts';
import type { SkillsTest } from './types.ts';

export async function writeSkill(ctx: SkillsTest, by: string, name: string, words: string) {
  const listed = await listSkills(ctx);

  const current = listed.find(
    (skill) =>
      skill.name === name &&
      (by === 'you'
        ? skill.layer === 'yours' && skill.state !== 'retired'
        : skill.state === 'in-force'),
  );

  const input = {
    name,
    ...(current === undefined ? {} : { version: current.version }),
    files: [
      {
        path: 'SKILL.md',
        text: `---\nname: ${name}\ndescription: About ${name}.\n---\n${words}\n`,
      },
    ],
  };

  return by === 'you'
    ? ctx.owner.attempt('skills.write', input)
    : openThread(ctx, by).act('skills.write', input);
}
