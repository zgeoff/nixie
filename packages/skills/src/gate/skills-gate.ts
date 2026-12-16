import { SKILL_SUBJECT_TYPE } from '../constants.ts';
import type { GateDecision, GateQuery, Skill } from '../types.ts';
import { renderSkillShownText } from './render-skill-shown-text.ts';

export interface SkillsGateOptions {
  readonly skills: readonly Skill[];
}

// v1's first-use rule: a call of a tool that a skill covers waits until the model holds the skill.
// The gate shows the skill in place of the call's result; the model holds a skill whose
// instructions reached it since the last compaction, by the gate or by skills_read.
export function skillsGate(
  options: SkillsGateOptions,
): (query: GateQuery, signal: AbortSignal) => Promise<GateDecision> {
  return (query) => {
    const seen = new Set(
      query.seen.filter((source) => source.type === SKILL_SUBJECT_TYPE).map((source) => source.id),
    );

    const covering = options.skills
      .filter((skill) => skill.coveredTools.includes(query.name) && !seen.has(skill.name))
      .toSorted((left, right) => (left.name < right.name ? -1 : 1));

    if (covering.length === 0) {
      return Promise.resolve({ kind: 'run' });
    }

    const shown = renderSkillShownText(query.name, covering);

    return Promise.resolve({
      kind: 'stop',
      text: shown.text,
      sources: shown.shown.map((skill) => ({ type: SKILL_SUBJECT_TYPE, id: skill.name })),
    });
  };
}
