import { parseSkillFrontmatter } from './parse-skill-frontmatter';

// A version whose SKILL.md fails today's checks covers nothing.
export function parseCoveredTools(instructions: string | null): readonly string[] {
  const document = instructions === null ? null : parseSkillFrontmatter(instructions);

  return document === null || !('frontmatter' in document) ? [] : document.frontmatter.coveredTools;
}
