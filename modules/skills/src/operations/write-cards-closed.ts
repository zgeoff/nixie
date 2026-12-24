import type { WriteTx } from '@heynixie/kernel';
import { SKILL_SUBJECT_TYPE } from '../constants.ts';
import type { SkillsScope } from '../state/create-skill-versions.ts';

// Closes each card about a skill that changed. A card names its asker's own skill, or the name alone
// when the asker has none, such as an edit the assistant makes to a skill of the owner's.
export async function writeCardsClosed(
  tx: WriteTx<SkillsScope>,
  name: string,
  itemID: string | null,
): Promise<void> {
  await tx.withdrawQuestions({ type: SKILL_SUBJECT_TYPE, id: name });

  if (itemID !== null) {
    await tx.withdrawQuestions({ type: SKILL_SUBJECT_TYPE, id: itemID });
  }
}
