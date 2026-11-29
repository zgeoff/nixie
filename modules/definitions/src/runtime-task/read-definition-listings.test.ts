import { expect, test } from 'bun:test';
import { writeTestTriggerFire } from '@heynixie/tasks/test-utils';
import invariant from 'tiny-invariant';
import { buildTestTaskYaml } from '../test-utils/build-test-task-yaml';
import { seedLostTaskVersions } from '../test-utils/seed-lost-task-versions';
import { startTestDefinitions } from '../test-utils/start-test-definitions';
import { readDefinitionListings } from './read-definition-listings';
import { requestDefinitionChange } from './request-definition-change';

async function setupTest() {
  const ctx = await startTestDefinitions();

  ctx.clock.advance(Date.parse('2027-03-08T00:00:00Z') - ctx.clock.now());

  return {
    ...ctx,
    list: () =>
      readDefinitionListings(ctx.writer.db, {
        now: ctx.clock.now(),
        readZone: () => Promise.resolve('UTC'),
      }),
  };
}

test('it lists a definition whose version is gone as unreadable, out of force, with no name', async () => {
  const ctx = await setupTest();

  await ctx.writeRepoTask('water-the-tomatoes', 'name: Water\nbrief: Water them.\n');
  await ctx.seed();

  await seedLostTaskVersions(ctx.writer);

  const listed = await ctx.list();

  expect(listed).toStrictEqual([
    {
      definitionID: 'water-the-tomatoes',
      name: null,
      enabled: false,
      isInForce: false,
      outOfForce: { reason: 'unreadable' },
      held: null,
      isUnreadable: false,
      trigger: null,
      rendered: null,
      next: null,
      tools: [],
      origin: 'definitions',
    },
  ]);
});

test('it lists a repo definition that a change removed as removed, with the short ID of that change', async () => {
  const ctx = await setupTest();

  await ctx.writeRepoTask('water-the-tomatoes', buildTestTaskYaml());
  await ctx.seed();

  const removal = await requestDefinitionChange(ctx.context, {
    kind: 'undefine',
    definitionID: 'water-the-tomatoes',
  });

  invariant(removal.status === 'changed', 'the undefine removed the definition');

  const listed = await ctx.list();

  expect(listed).toStrictEqual([
    {
      definitionID: 'water-the-tomatoes',
      name: 'Water the tomatoes',
      enabled: true,
      isInForce: false,
      outOfForce: { reason: 'removed', changeID: removal.shortID },
      held: null,
      isUnreadable: false,
      trigger: expect.any(Object),
      rendered: 'every Friday at 08:00 (UTC)',
      next: null,
      tools: expect.any(Array),
      origin: 'nixie',
    },
  ]);
});

test('it lists a disabled definition as disabled', async () => {
  const ctx = await setupTest();

  await ctx.writeRepoTask('water-the-tomatoes', buildTestTaskYaml({ isEnabled: false }));
  await ctx.seed();

  const listed = await ctx.list();

  expect(listed).toStrictEqual([
    {
      definitionID: 'water-the-tomatoes',
      name: 'Water the tomatoes',
      enabled: false,
      isInForce: false,
      outOfForce: { reason: 'disabled' },
      held: null,
      isUnreadable: false,
      trigger: expect.any(Object),
      rendered: 'every Friday at 08:00 (UTC)',
      next: null,
      tools: expect.any(Array),
      origin: 'definitions',
    },
  ]);
});

test('it lists a one-shot that already fired as spent', async () => {
  const ctx = await setupTest();

  await ctx.writeRepoTask(
    'dentist',
    'name: Dentist\nbrief: Remind me.\ntrigger:\n  at: "2027-03-09T14:00:00Z"\n',
  );

  await writeTestTriggerFire(ctx.tasks, 'earlier-thread', {
    definitionHash: 'hash-0',
    definitionID: 'dentist',
    kind: 'at',
    dedupeKey: 'dentist|2027-03-09T14:00:00.000Z',
    scheduledFor: '2027-03-09T14:00:00.000Z',
  });

  await ctx.seed();

  const listed = await ctx.list();

  expect(listed).toStrictEqual([
    {
      definitionID: 'dentist',
      name: 'Dentist',
      enabled: true,
      isInForce: false,
      outOfForce: { reason: 'spent' },
      held: null,
      isUnreadable: false,
      trigger: { at: '2027-03-09T14:00:00Z' },
      rendered: expect.any(String),
      next: null,
      tools: expect.any(Array),
      origin: 'definitions',
    },
  ]);
});

test('it lists a definition in force with no reason', async () => {
  const ctx = await setupTest();

  await ctx.writeRepoTask('water-the-tomatoes', buildTestTaskYaml());
  await ctx.seed();

  const listed = await ctx.list();

  expect(listed).toStrictEqual([
    {
      definitionID: 'water-the-tomatoes',
      name: 'Water the tomatoes',
      enabled: true,
      isInForce: true,
      outOfForce: null,
      held: null,
      isUnreadable: false,
      trigger: expect.any(Object),
      rendered: 'every Friday at 08:00 (UTC)',
      next: 'Fri 12 Mar',
      tools: expect.any(Array),
      origin: 'definitions',
    },
  ]);
});
