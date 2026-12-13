import { expect, test } from 'bun:test';
import { writeTestTriggerFire } from '@heynixie/tasks/test-utils';
import invariant from 'tiny-invariant';
import { buildTestDefineInput } from '../test-utils/build-test-define-input';
import { buildTestTaskYaml } from '../test-utils/build-test-task-yaml';
import { seedLostTaskVersions } from '../test-utils/seed-lost-task-versions';
import { startTestDefinitions } from '../test-utils/start-test-definitions';
import { readDefinitionListings } from './read-definition-listings';
import { requestDefinitionChange } from './request-definition-change';

async function setupTest() {
  const ctx = await startTestDefinitions();

  return {
    ...ctx,
    list: () =>
      readDefinitionListings(ctx.writer.db, {
        now: ctx.clock.now(),
        readZone: () => Promise.resolve('UTC'),
      }),
  };
}

test('it lists a definition in force with no reason', async () => {
  const ctx = await setupTest();

  ctx.clock.advance(Date.parse('2027-03-08T00:00:00Z') - ctx.clock.now());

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
      removedBy: null,
      held: null,
      trigger: {
        schedule: {
          repeat: { frequency: 'weekly', byDay: ['fri'], at: ['08:00'], starts: '2026-11-20' },
          zone: 'owner',
          catchUp: 'once',
        },
      },
      rendered: 'every Friday at 08:00 (UTC)',
      next: 'Fri 12 Mar',
      context: 'fresh',
      tools: ['task.list', 'task.message', 'task.report', 'time.now'],
      origin: 'definitions',
    },
  ]);
});

test('it lists a repo definition that a change removed as removed, with the short ID of the change', async () => {
  const ctx = await setupTest();

  ctx.clock.advance(Date.parse('2027-03-08T00:00:00Z') - ctx.clock.now());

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
      outOfForce: 'removed',
      removedBy: removal.shortID,
      held: null,
      trigger: {
        schedule: {
          repeat: { frequency: 'weekly', byDay: ['fri'], at: ['08:00'], starts: '2026-11-20' },
          zone: 'owner',
          catchUp: 'once',
        },
      },
      rendered: 'every Friday at 08:00 (UTC)',
      next: null,
      context: 'fresh',
      tools: ['task.list', 'task.message', 'task.report', 'time.now'],
      origin: 'nixie',
    },
  ]);
});

test('it lists a disabled definition as disabled', async () => {
  const ctx = await setupTest();

  ctx.clock.advance(Date.parse('2027-03-08T00:00:00Z') - ctx.clock.now());

  await ctx.writeRepoTask('water-the-tomatoes', buildTestTaskYaml({ isEnabled: false }));
  await ctx.seed();

  const listed = await ctx.list();

  expect(listed).toStrictEqual([
    {
      definitionID: 'water-the-tomatoes',
      name: 'Water the tomatoes',
      enabled: false,
      isInForce: false,
      outOfForce: 'disabled',
      removedBy: null,
      held: null,
      trigger: {
        schedule: {
          repeat: { frequency: 'weekly', byDay: ['fri'], at: ['08:00'], starts: '2026-11-20' },
          zone: 'owner',
          catchUp: 'once',
        },
      },
      rendered: 'every Friday at 08:00 (UTC)',
      next: null,
      context: 'fresh',
      tools: ['task.list', 'task.message', 'task.report', 'time.now'],
      origin: 'definitions',
    },
  ]);
});

test('it lists a one-shot that has fired as spent', async () => {
  const ctx = await setupTest();

  ctx.clock.advance(Date.parse('2027-03-08T00:00:00Z') - ctx.clock.now());

  await ctx.writeRepoTask(
    'dentist',
    'name: Dentist\nbrief: Remind me.\ntrigger:\n  at: "2027-03-09T14:00:00Z"\n',
  );

  await ctx.seed();

  await writeTestTriggerFire(ctx.tasks, 'earlier-thread', {
    definitionHash: 'hash-0',
    definitionID: 'dentist',
    kind: 'at',
    dedupeKey: 'dentist|2027-03-09T14:00:00.000Z',
    scheduledFor: '2027-03-09T14:00:00.000Z',
  });

  const listed = await ctx.list();

  expect(listed).toStrictEqual([
    {
      definitionID: 'dentist',
      name: 'Dentist',
      enabled: true,
      isInForce: false,
      outOfForce: 'spent',
      removedBy: null,
      held: null,
      trigger: { at: '2027-03-09T14:00:00Z' },
      rendered: 'once on Tue 9 Mar at 14:00',
      next: null,
      context: 'fresh',
      tools: ['task.list', 'task.message', 'task.report', 'time.now'],
      origin: 'definitions',
    },
  ]);
});

test('it lists a definition from a change whose version is lost as unreadable', async () => {
  const ctx = await setupTest();

  ctx.clock.advance(Date.parse('2027-03-08T00:00:00Z') - ctx.clock.now());

  await ctx.seed();

  await requestDefinitionChange(ctx.context, { kind: 'define', input: buildTestDefineInput({}) });
  await seedLostTaskVersions(ctx.writer);

  const listed = await ctx.list();

  expect(listed).toStrictEqual([
    {
      definitionID: 'water-the-tomatoes',
      name: null,
      enabled: false,
      isInForce: false,
      outOfForce: 'unreadable',
      removedBy: null,
      held: null,
      trigger: null,
      rendered: null,
      next: null,
      context: null,
      tools: [],
      origin: 'nixie',
    },
  ]);
});

test('it lists a repo definition whose version is lost as unreadable, with no name', async () => {
  const ctx = await setupTest();

  ctx.clock.advance(Date.parse('2027-03-08T00:00:00Z') - ctx.clock.now());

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
      outOfForce: 'unreadable',
      removedBy: null,
      held: null,
      trigger: null,
      rendered: null,
      next: null,
      context: null,
      tools: [],
      origin: 'definitions',
    },
  ]);
});

test('it lists a removed repo definition whose earlier version is lost as removed, with no name', async () => {
  const ctx = await setupTest();

  ctx.clock.advance(Date.parse('2027-03-08T00:00:00Z') - ctx.clock.now());

  await ctx.writeRepoTask('water-the-tomatoes', buildTestTaskYaml());
  await ctx.seed();

  const removal = await requestDefinitionChange(ctx.context, {
    kind: 'undefine',
    definitionID: 'water-the-tomatoes',
  });

  invariant(removal.status === 'changed', 'the undefine removed the definition');

  await seedLostTaskVersions(ctx.writer);

  const listed = await ctx.list();

  expect(listed).toStrictEqual([
    {
      definitionID: 'water-the-tomatoes',
      name: null,
      enabled: false,
      isInForce: false,
      outOfForce: 'removed',
      removedBy: removal.shortID,
      held: null,
      trigger: null,
      rendered: null,
      next: null,
      context: null,
      tools: [],
      origin: 'nixie',
    },
  ]);
});
