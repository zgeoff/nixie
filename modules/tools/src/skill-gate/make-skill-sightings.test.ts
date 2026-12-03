import { expect, test } from 'bun:test';
import { makeSkillSightings } from './make-skill-sightings';

test('it holds each seeded sighting', () => {
  const sightings = makeSkillSightings([{ name: 'memory-items', skillHash: 'sha256:a' }]);

  expect(sightings.has({ name: 'memory-items', skillHash: 'sha256:a' })).toBeTrue();
});

test('it holds no sighting of another version of a seen skill', () => {
  const sightings = makeSkillSightings([{ name: 'memory-items', skillHash: 'sha256:a' }]);

  expect(sightings.has({ name: 'memory-items', skillHash: 'sha256:b' })).toBeFalse();
});

test('it lists each sighting once, in the order the context saw them', () => {
  const sightings = makeSkillSightings([{ name: 'notes', skillHash: 'sha256:n' }]);

  sightings.add({ name: 'memory-items', skillHash: 'sha256:a' });
  sightings.add({ name: 'notes', skillHash: 'sha256:n' });

  expect(sightings.list()).toStrictEqual([
    { name: 'notes', skillHash: 'sha256:n' },
    { name: 'memory-items', skillHash: 'sha256:a' },
  ]);
});
