// A skill version, by name and content hash, as the model's context has seen it.
export interface SkillSighting {
  readonly name: string;
  readonly skillHash: string;
}

// A skill whose covered tools name the called tool, with what the model reads when it is shown.
export interface CoveringSkill extends SkillSighting {
  // the SKILL.md body without its frontmatter
  readonly text: string;

  // the skill's other files, sorted
  readonly files: readonly string[];
}

// The skills that one model loop's current context holds: one turn attempt's, or one worker run's.
export interface SkillSightings {
  readonly has: (sighting: SkillSighting) => boolean;
  readonly add: (sighting: SkillSighting) => void;

  // every sighting so far, in the order the context saw them
  readonly list: () => readonly SkillSighting[];
}
