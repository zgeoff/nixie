import { isListed } from '../lists/is-listed.ts';
import { pickInForce } from '../lists/pick-in-force.ts';
import { buildShownSkill } from '../state/build-shown-skill.ts';
import type { AnySkill, GateDecision, ListedGateQuery } from '../types.ts';
import { renderSkillShownText } from './render-skill-shown-text.ts';

export interface SkillsGateOptions {
  // every skill, retired ones too, from the committed state
  readonly list: () => readonly AnySkill[];
}

// The first-use rule: a covered call waits until the model holds the instructions of any
// skill of the name, at any version. Only the gate's own text and skills_read's instructions give their shown item.
export function skillsGate(
  options: SkillsGateOptions,
): (query: ListedGateQuery, signal: AbortSignal) => Promise<GateDecision> {
  return (query) => Promise.resolve(pickGateDecision(options, query));
}

function pickGateDecision(options: SkillsGateOptions, query: ListedGateQuery): GateDecision {
  const skills = options.list();

  const shownParts = new Set(query.seenItems.map(pickSkillPart));

  const covering = pickInForce(skills).filter(
    (skill) =>
      isListed(query.listed, skill) &&
      skill.coveredTools.includes(query.toolName) &&
      !shownParts.has(pickSkillPart(buildShownSkill(skill))),
  );

  if (covering.length === 0) {
    return { kind: 'run' };
  }

  const shown = renderSkillShownText(query.name, covering);

  return {
    kind: 'stop',
    text: shown.text,
    shownItems: shown.shown.map((skill) => buildShownSkill(skill)),
  };
}

// A shown item without its version.
function pickSkillPart(shownItem: string): string {
  return shownItem.slice(0, shownItem.lastIndexOf('@'));
}
