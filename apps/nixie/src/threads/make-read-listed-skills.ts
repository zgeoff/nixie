import { isCallThreadID } from '@heynixie/calls';
import type { WiredRead } from '@heynixie/kernel';
import type { ThreadSkills } from '@heynixie/skills';
import { match } from 'ts-pattern';
import type { ThreadScope } from './make-thread-scope.ts';

export interface ListedSkillsNeeds {
  readonly readScope: (wired: WiredRead, threadID: string) => Promise<ThreadScope>;
  readonly readTaskSkills: (wired: WiredRead, threadID: string) => Promise<ThreadSkills>;
}

// Which skills a thread lists. The conversation's threads and a call have every skill that is on, a
// blind review none, and a task those it was given.
export function makeReadListedSkills(
  needs: ListedSkillsNeeds,
): (wired: WiredRead, threadID: string) => Promise<ThreadSkills> {
  return async (wired, threadID) => {
    const scope = await needs.readScope(wired, threadID);

    return match(scope)
      .returnType<ThreadSkills | Promise<ThreadSkills>>()
      .with('conversation', () => 'all')
      .with('blind', () => [])
      .with('other', () =>
        isCallThreadID(threadID) ? 'all' : needs.readTaskSkills(wired, threadID),
      )
      .exhaustive();
  };
}
