// The SKILL.md text without its frontmatter: what skill_read returns with no path, and what a call
// of one of the skill's tools shows.
export function toSkillBody(files: ReadonlyMap<string, string>): string {
  const text = files.get('SKILL.md') ?? '';

  return text.replace(/^---\n[\s\S]*?\n---(?:\n|$)/u, '');
}
