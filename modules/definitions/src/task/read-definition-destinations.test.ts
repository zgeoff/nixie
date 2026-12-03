import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { seedTaskVersions } from '../test-utils/seed-task-versions';
import { startTestDefinitions } from '../test-utils/start-test-definitions';
import { readDefinitionDestinations } from './read-definition-destinations';

test('it reads the destinations that a stored version lists', async () => {
  const ctx = await startTestDefinitions();

  const [seeded] = await seedTaskVersions(ctx.writer, [
    {
      definitionID: 'water-the-tomatoes',
      name: 'Water the tomatoes',
      brief: 'Tell Sam when the tomatoes need water.',
      destinations: ['sam@example.org', '*@garden.example'],
    },
  ]);

  invariant(seeded, 'the version is stored');

  const destinations = await readDefinitionDestinations(ctx.writer.db, seeded.definitionHash);

  expect(destinations).toStrictEqual(['sam@example.org', '*@garden.example']);
});

test('it reads no destination from a version that lists none', async () => {
  const ctx = await startTestDefinitions();

  const [seeded] = await seedTaskVersions(ctx.writer, [
    { definitionID: 'water-the-tomatoes', name: 'Water the tomatoes', brief: 'Check the beds.' },
  ]);

  invariant(seeded, 'the version is stored');

  const destinations = await readDefinitionDestinations(ctx.writer.db, seeded.definitionHash);

  expect(destinations).toStrictEqual([]);
});

test('it reads no destination from a version that is not stored', async () => {
  const ctx = await startTestDefinitions();
  const destinations = await readDefinitionDestinations(ctx.writer.db, 'sha256:missing');

  expect(destinations).toStrictEqual([]);
});
