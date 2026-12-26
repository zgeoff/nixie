import { skills } from '../skills.ts';
import type { SkillToInclude, ThreadSkills } from '../types.ts';

interface Options {
  readonly lists?: Readonly<Record<string, ThreadSkills>>;
  readonly included?: readonly SkillToInclude[];
}

export function buildSkills(options: Options = {}) {
  const lists = new Map(Object.entries(options.lists ?? {}));

  return skills({
    isOwner: (actor) => actor.id === 'owner',
    readListed: (_wired, threadID) => {
      const listed = lists.has(threadID) ? (lists.get(threadID) ?? null) : 'all';

      return Promise.resolve(listed);
    },
    renderOutsideText: (text) => text,
    ...(options.included === undefined ? {} : { included: options.included }),
  });
}
