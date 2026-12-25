import { checkWrittenSkill } from '@heynixie/skills';
import type { ConversionAct, ImportedSkill } from '../types.ts';

// The owner's skills whose name a skill in force of the assistant holds. These come in as records
// beside that one, each at its time. A skill that fails the checks is left to its act, which reports
// why.
export function collectStoodInFor(
  acts: readonly ConversionAct[],
  written: readonly ImportedSkill[],
): readonly ImportedSkill[] {
  const inForce = new Map(
    written.filter((skill) => skill.retiredAtMs === null).map((skill) => [skill.name, skill]),
  );

  return acts.flatMap((act) => {
    const front = act.operation === 'skills.write' ? inForce.get(act.input.name) : undefined;

    if (act.operation !== 'skills.write' || front === undefined) {
      return [];
    }

    const checked = checkWrittenSkill(act.input.name, act.input.files);

    return checked.kind === 'refused'
      ? []
      : [
          {
            name: act.input.name,
            version: checked.skill.version,
            files: Object.fromEntries(checked.skill.files),
            writtenAtMs: front.writtenAtMs,
            retiredAtMs: null,
            isUndone: false,
            sourceSequences: [],
          },
        ];
  });
}
