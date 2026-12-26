import type { ReadTx } from '@heynixie/kernel';
import { SKILL_SUBJECT_TYPE } from '../constants.ts';
import type { SkillsScope } from '../state/create-skill-versions.ts';

export interface NameSubject {
  readonly type: typeof SKILL_SUBJECT_TYPE;
  readonly id: string;
}

// What a card names for a skill that may not exist yet, so a change of any skill of the name finds the
// card. The log keeps these IDs in the clear and a forget leaves them, so it holds a keyed digest and
// never the name.
export function toNameSubject(
  tx: Pick<ReadTx<SkillsScope>, 'fingerprint'>,
  name: string,
): NameSubject {
  return { type: SKILL_SUBJECT_TYPE, id: tx.fingerprint(`skill-name:${name}`) };
}
