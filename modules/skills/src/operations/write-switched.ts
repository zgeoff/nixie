import type { WriteTx } from '@heynixie/kernel';
import { SWITCHED_KIND, SWITCH_SUBJECT_TYPE } from '../constants.ts';
import type { SwitchedClear } from '../schema/switched-clear-schema.ts';
import type { SkillsScope } from '../state/create-skill-versions.ts';

// Records one press of a switch. It holds IDs alone, so a forget has nothing to erase in it.
export async function writeSwitched(
  tx: WriteTx<SkillsScope>,
  switched: SwitchedClear,
): Promise<void> {
  await tx.append({
    kind: SWITCHED_KIND,
    subject: tx.newSubject(SWITCH_SUBJECT_TYPE),
    clear: { isOn: switched.isOn, skillIDs: [...switched.skillIDs] },
    payload: {},
    copies: [],
  });
}
