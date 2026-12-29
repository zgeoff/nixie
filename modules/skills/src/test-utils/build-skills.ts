import { skills } from '../skills.ts';
import type { SkillToInclude, ThreadSkills } from '../types.ts';

interface Options {
  readonly lists?: ReadonlyMap<string, ThreadSkills>;
  readonly included?: readonly SkillToInclude[];
}

export function buildSkills(options: Options = {}) {
  const lists = options.lists ?? new Map<string, ThreadSkills>();

  return skills({
    isOwner: (actor) => actor.id === 'owner',
    readListed: (_wired, threadID) => {
      if (threadID === null) {
        return Promise.resolve(null);
      }

      const listed = lists.has(threadID) ? (lists.get(threadID) ?? null) : 'all';

      return Promise.resolve(listed);
    },
    ...(options.included === undefined ? {} : { included: options.included }),
  });
}
