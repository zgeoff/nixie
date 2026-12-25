import { isListed } from '../lists/is-listed.ts';
import { buildShownSkill } from '../state/build-shown-skill.ts';
import type { GateDecision, ListedGateQuery, ListedSkill } from '../types.ts';
import { renderSkillShownText } from './render-skill-shown-text.ts';

export interface SkillsGateOptions {
  // the skills in force, from the committed state
  readonly list: () => readonly ListedSkill[];

  // fences a skill's text as text from outside nixie, as the tool surface fences a result
  readonly renderOutsideText: (text: string) => string;
}

// The first-use rule: a covered call waits until the model holds any version of the skill's
// instructions. Only the gate's own text and skills_read's instructions give their shown item.
export function skillsGate(
  options: SkillsGateOptions,
): (query: ListedGateQuery, signal: AbortSignal) => Promise<GateDecision> {
  return (query) => Promise.resolve(pickGateDecision(options, query));
}

function pickGateDecision(options: SkillsGateOptions, query: ListedGateQuery): GateDecision {
  const held = new Set(
    query.seenItems.map((shownItem) => shownItem.slice(0, shownItem.lastIndexOf('@'))),
  );

  const covering = options
    .list()
    .filter(
      (skill) =>
        isListed(query.listed, skill) &&
        skill.coveredTools.includes(query.toolName) &&
        !held.has(`skills:${skill.item.id}`),
    );

  if (covering.length === 0) {
    return { kind: 'run' };
  }

  const shown = renderSkillShownText(query.name, covering, options.renderOutsideText);

  return {
    kind: 'stop',
    text: shown.text,
    sources: shown.shown.map((skill) => skill.item),
    shownItems: shown.shown.map((skill) => buildShownSkill(skill)),
  };
}
