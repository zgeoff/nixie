import invariant from 'tiny-invariant';
import { openThread } from './open-thread.ts';
import type { SkillsTest } from './types.ts';

export async function readSkill(ctx: SkillsTest, by: string, name: string) {
  const read =
    by === 'you'
      ? await ctx.owner.attempt('skills.read', { name })
      : await openThread(ctx, by).act('skills.read', { name });

  invariant(read.kind === 'done', 'the skill was read');

  return read.value.kind === 'skill' ? read.value.text : read.value.kind;
}
