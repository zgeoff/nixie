import type { ListedSkill } from '../types.ts';

// One mark for the whole catalog, so an older catalog still in context never hides a newer one: its
// ID is a digest of each listed skill's item ID and version number.
export function buildCatalogMark(skills: readonly ListedSkill[]): string {
  const lines = skills.map((skill) => `${skill.item.id}@${String(skill.number)}\n`).toSorted();

  const digest = new Bun.CryptoHasher('sha256').update(lines.join('')).digest('hex');

  return `skills-catalog:${digest}@1`;
}
