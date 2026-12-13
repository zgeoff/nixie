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
