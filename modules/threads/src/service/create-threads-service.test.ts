import { expect, expectTypeOf, test } from 'bun:test';
import { defineCapabilities } from '@heynixie/kernel';
import type { Feature, OperationsOf } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { buildLetters } from '../test-utils/build-letters.ts';
import type { LettersOffers } from '../test-utils/build-letters.ts';
import { threads } from '../threads.ts';
import type { TriggersOf } from '../types.ts';
import type { ThreadsOptions, ThreadsService } from './types.ts';

function setupTest() {
  const letters = buildLetters({ readLetters: () => [] });

  const service = threads.create({
    actorID: 'assistant',
    userID: 'user',
    operationsFor: () => [],
    isKindNamed: () => true,
    wakeLimit: { times: 4, tells: 'home' },
  });

  type Operations = OperationsOf<[typeof letters], [ThreadsService]>;

  // A distribution's table: a row for each operation, and one for each trigger its features offer.
  const buildTable = (features: readonly Feature[]) =>
    defineCapabilities<Operations & TriggersOf<'letters', LettersOffers>>(features)({
      'letters.forget': ['you'],
      'letters.arrived': ['chores'],
      'kernel.answer': ['you'],
      'kernel.withdraw': ['chores'],
      'kernel.mark-seen': ['you'],
      'kernel.list-proposals': [],
      'kernel.questions': ['you'],
      'kernel.activity': ['you'],
      'kernel.result': ['you'],
      'kernel.forget': ['you'],
      'kernel.actors': ['you'],
      'kernel.pause': ['you'],
      'kernel.resume': ['you'],
      'kernel.status': ['you'],
      'threads.read-restored': ['you'],
      'threads.wait': [],
      'threads.list-waits': [],
      'threads.stop-wait': [],
    });

  const searchable = threads.create({
    actorID: 'assistant',
    userID: 'user',
    operationsFor: () => [],
    isKindNamed: () => true,
    wakeLimit: { times: 4, tells: 'home' },
    isRecordSearchable: true,
    scrubText: (text) => text,
  });

  return {
    letters,
    service,
    searchable,
    start: (features: readonly Feature[]) =>
      startTestHost({ features, services: [service], capabilities: buildTable(features) }),
  };
}

test('it starts with a row for each trigger that a feature offers, in a table typed by its triggers', async () => {
  const ctx = setupTest();
  const started = ctx.start([ctx.letters]);

  await expect(started).resolves.toMatchObject({ host: expect.any(Object) });
});

test('it refuses a searchable record with no way to scrub what a read shows', () => {
  const options: ThreadsOptions = {
    actorID: 'assistant',
    userID: 'user',
    operationsFor: () => [],
    isKindNamed: () => true,
    wakeLimit: { times: 4, tells: 'home' },
    isRecordSearchable: true,
  };

  expect(() => threads.create(options)).toThrowWithMessage(Error, /scrubText/u);
});

test('it offers no threads.read and uses no search unless the record is searchable', () => {
  const ctx = setupTest();

  const read = [ctx.service, ctx.searchable].map((service) => ({
    operations: Object.keys(service.owner.operations),
    uses: service.owner.uses.map((use) => use.service),
  }));

  expect(read).toStrictEqual([
    {
      operations: [
        'threads.read-restored',
        'threads.wait',
        'threads.list-waits',
        'threads.stop-wait',
      ],
      uses: [],
    },
    {
      operations: [
        'threads.read',
        'threads.read-restored',
        'threads.wait',
        'threads.list-waits',
        'threads.stop-wait',
      ],
      uses: ['search'],
    },
  ]);
});

test('#TriggersOf names each trigger a feature offers by its full name', () => {
  expectTypeOf<keyof TriggersOf<'letters', LettersOffers>>().toEqualTypeOf<'letters.arrived'>();
});

test('it refuses to start with a row for the trigger of a feature that is not installed, by name', async () => {
  const ctx = setupTest();
  const started = ctx.start([]);

  await expect(started).rejects.toThrow(
    /it has a row for letters\.arrived, letters\.forget, which nothing installs/u,
  );
});
