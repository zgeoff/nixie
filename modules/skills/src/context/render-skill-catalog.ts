import type { ListedSkill } from '../types.ts';

// The catalog: a line for each skill with its description, in name order. Past the cap, the last
// skills lose their descriptions and keep only their names.
export function renderSkillCatalog(
  skills: readonly ListedSkill[],
  capTokens: number,
): string | null {
  if (skills.length === 0) {
    return null;
  }

  const sorted = skills.toSorted((left, right) => (left.name < right.name ? -1 : 1));
  const texts = sorted.map((_skill, index) => buildCatalogText(sorted, sorted.length - index));

  return texts.find((text) => countTokens(text) <= capTokens) ?? buildCatalogText(sorted, 0);
}

const CATALOG_HEAD = [
  '<skills>',
  'Each skill below is a procedure you can follow. Read one with skills_read when a task matches its description. A skill grants nothing: every action it describes is still a tool call that nixie decides on.',
].join('\n');

function buildCatalogText(sorted: readonly ListedSkill[], kept: number): string {
  const cutNames = sorted.slice(kept).map((skill) => skill.name);

  return [
    CATALOG_HEAD,
    ...sorted.slice(0, kept).map((skill) => `- ${skill.name}: ${toOneLine(skill.description)}`),
    ...(cutNames.length === 0
      ? []
      : [`- More skills, without descriptions: ${cutNames.join(', ')}`]),
    '</skills>',
  ].join('\n');
}

// A description keeps to its own line and can't close the block, so none of its words read as nixie's.
function toOneLine(description: string): string {
  return description.replaceAll(/\s+/gu, ' ').replaceAll('<', '&lt;');
}

// The model loop's own estimate of a text's tokens.
function countTokens(text: string): number {
  return Math.ceil(text.length / 4);
}
