import type { SkillSighting, SkillSightings } from './types';

export function makeSkillSightings(seed: readonly SkillSighting[]): SkillSightings {
  const seen = new Map<string, SkillSighting>();

  const add = (sighting: SkillSighting) => {
    const key = `${sighting.name}\0${sighting.skillHash}`;

    if (!seen.has(key)) {
      seen.set(key, { name: sighting.name, skillHash: sighting.skillHash });
    }
  };

  for (const sighting of seed) {
    add(sighting);
  }

  return {
    has: (sighting) => seen.has(`${sighting.name}\0${sighting.skillHash}`),
    add,
    list: () => [...seen.values()],
  };
}
