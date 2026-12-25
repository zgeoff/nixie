import type { WriteTx } from '@heynixie/kernel';
import { SWITCHED_KIND, SWITCH_SUBJECT_TYPE } from '../constants.ts';
import type { SwitchedClear } from '../schema/switched-clear-schema.ts';
import type { SkillsScope } from '../state/create-skill-versions.ts';

// Records one press of a switch. It holds IDs, and a name that comes from the code, so a forget has nothing to erase in it.
export async function writeSwitched(
  tx: WriteTx<SkillsScope>,
  switched: Pick<SwitchedClear, 'isOn'> & Partial<SwitchedClear>,
): Promise<void> {
  await tx.append({
    kind: SWITCHED_KIND,
    subject: tx.newSubject(SWITCH_SUBJECT_TYPE),
    clear: {
      isOn: switched.isOn,
      skillIDs: [...(switched.skillIDs ?? [])],
      ...(switched.included === undefined ? {} : { included: switched.included }),
    },
    payload: {},
    copies: [],
  });
}
