// The SKILL.md body without its frontmatter, as skill.read returns it.
export function toSkillBody(files: ReadonlyMap<string, string>): string {
  const text = files.get('SKILL.md') ?? '';

  return text.replace(/^---\n[\s\S]*?\n---(?:\n|$)/u, '');
}
