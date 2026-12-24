import type { Impact } from '@heynixie/kernel';
import { SKILL_SUBJECT_TYPE } from '../constants.ts';
import type { ListedSkill } from '../types.ts';

export interface ChangedSkill {
  readonly name: string;

  // every skill that has the name
  readonly named: readonly ListedSkill[];

  // False for new words, because an undo brings the old ones back and not what the assistant did by the
  // new ones meanwhile.
  readonly undoable: boolean;
}

// A newer proposal for a skill closes the older one's card. It uses the name, because a change to the
// user's skill of that name can end a change to the assistant's, and each skill that has the name, so a
// forget of one closes the card.
export function toChangeImpact(changed: ChangedSkill): Impact {
  return {
    changesData: true,
    undoable: changed.undoable,
    destinations: [],
    widensAccess: false,
    uses: [
      { type: SKILL_SUBJECT_TYPE, id: changed.name },
      ...changed.named.map((skill) => skill.item),
    ],
    replacesOlder: true,
  };
}
