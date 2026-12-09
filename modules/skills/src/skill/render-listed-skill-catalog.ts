import type { SkillVersion } from '@heynixie/definitions';
import { renderSkillCatalog } from './render-skill-catalog';

// The catalog of a run whose list is its own. A listed skill that the run could not load, because a
// seed removed it, gets a line of its own, so the model says so instead of reporting as if it had
// read it. The line sits outside the cap, because the cap only drops descriptions.
export function renderListedSkillCatalog(
  list: readonly string[],
  skills: readonly Pick<SkillVersion, 'name' | 'frontmatter'>[],
  capTokens: number,
): string | null {
  const loaded = new Set(skills.map((skill) => skill.name));

  const missing = [...new Set(list)].filter((name) => !loaded.has(name)).toSorted();
  const catalog = renderSkillCatalog(skills, capTokens).text;

  const parts = [
    ...(catalog === null ? [] : [catalog]),
    ...(missing.length === 0
      ? []
      : [
          [
            '<missing-skills>',
            `Your skill list names these skills, but nixie no longer has them, so you can't read them: ${missing.join(', ')}. Say so in your report.`,
            '</missing-skills>',
          ].join('\n'),
        ]),
  ];

  return parts.length === 0 ? null : parts.join('\n\n');
}
