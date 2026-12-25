import { buildShownSkill } from '../state/build-shown-skill.ts';
import type { AnySkill } from '../types.ts';

// One shown item for the whole catalog, so an older catalog still in context never hides a newer one: its
// ID is a digest of each listed skill's shown item, and of the names that are gone.
export function buildShownCatalog(
  skills: readonly AnySkill[],
  missing: readonly string[] = [],
): string {
  const lines = [
    ...skills.map((skill) => `${buildShownSkill(skill)}\n`).toSorted(),
    ...missing.map((name) => `missing:${name}\n`),
  ];

  const digest = new Bun.CryptoHasher('sha256').update(lines.join('')).digest('hex');

  return `skills-catalog:${digest}@1`;
}
