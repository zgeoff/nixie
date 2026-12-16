import { SKILL_SUBJECT_TYPE } from '../constants.ts';
import type { GateDecision, GateQuery, SkillsListPorts } from '../types.ts';
import { renderSkillShownText } from './render-skill-shown-text.ts';

// v1's first-use rule: a call of a tool that a skill covers waits until the model holds the skill.
// The gate shows the skill in place of the call's result; the model holds a skill whose
// instructions reached it since the last compaction, by the gate or by skills_read.
export function skillsGate(
  options: SkillsListPorts,
): (query: GateQuery, signal: AbortSignal) => Promise<GateDecision> {
  return async (query) => {
    if (query.threadID !== options.conversationThreadID) {
      return { kind: 'run' };
    }

    const listed = await options.callList();

    if (listed.kind !== 'done') {
      throw new Error(`skills.list ended ${listed.kind}: ${JSON.stringify(listed)}`);
    }

    const seen = new Set(
      query.seen.filter((source) => source.type === SKILL_SUBJECT_TYPE).map((source) => source.id),
    );

    const covering = listed.value.skills.filter(
      (skill) => skill.coveredTools.includes(query.name) && !seen.has(skill.name),
    );

    if (covering.length === 0) {
      return { kind: 'run' };
    }

    const shown = renderSkillShownText(query.name, covering);

    return {
      kind: 'stop',
      text: shown.text,
      sources: shown.shown.map((skill) => ({ type: SKILL_SUBJECT_TYPE, id: skill.name })),
    };
  };
}
