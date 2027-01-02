import { expect, test } from 'bun:test';
import { createKernelPorts, defineCapabilities, defineFeature } from '@heynixie/kernel';
import type { Feature, OperationsOf, Scope } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { z } from 'zod';
import { buildLetters } from '../test-utils/build-letters.ts';
import { threads } from '../threads.ts';
import type { ThreadsOptions, ThreadsService } from './types.ts';

function setupTest() {
  const kernelPorts = createKernelPorts();
  const letters = buildLetters({ readLetters: () => [] });

  const service = threads.create({
    capability: kernelPorts.capability,
    worker: 'assistant',
    isUserMessage: (id) => id === 'user',
    operationsFor: () => [],
    isKindNamed: () => true,
    wakeLimit: { times: 4 },
  });

  type Operations = OperationsOf<[typeof letters], [ThreadsService]>;

  // A distribution's table: a row for each operation, and one for each trigger its features offer.
  const buildTable = (features: readonly Feature[]) =>
    defineCapabilities<Operations & { 'letters.arrived': object }>(features)({
      'letters.forget': ['you'],
      'letters.arrived': ['chores'],
      'kernel.answer': ['you'],
      'kernel.withdraw': ['chores'],
      'kernel.mark-seen': ['you'],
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
    capability: kernelPorts.capability,
    worker: 'assistant',
    isUserMessage: (id) => id === 'user',
    operationsFor: () => [],
    isKindNamed: () => true,
    wakeLimit: { times: 4 },
    isRecordSearchable: true,
    scrubText: (text) => text,
  });

  return {
    letters,
    service,
    searchable,
    start: (features: readonly Feature[]) =>
      startTestHost({
        ports: kernelPorts,
        features,
        services: [service],
        capabilities: buildTable(features),
      }),
  };
}

test('it starts with a row for each trigger that a feature offers, in a table typed by its triggers', async () => {
  const ctx = setupTest();
  const started = ctx.start([ctx.letters]);

  await expect(started).resolves.toMatchObject({ host: expect.any(Object) });
});

test('it refuses a searchable record with no way to scrub what a read shows', () => {
  const kernelPorts = createKernelPorts();

  const options: ThreadsOptions = {
    capability: kernelPorts.capability,
    worker: 'assistant',
    isUserMessage: (id) => id === 'user',
    operationsFor: () => [],
    isKindNamed: () => true,
    wakeLimit: { times: 4 },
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

test('it refuses to start with a row for the trigger of a feature that is not installed, by name', async () => {
  const ctx = setupTest();
  const started = ctx.start([]);

  await expect(started).rejects.toThrow(
    /it has a row for letters\.arrived, letters\.forget, which nothing installs/u,
  );
});

test('it refuses to start when a trigger has the name of an operation', async () => {
  const kernelPorts = createKernelPorts();
  const rang = threads.messages.type({ value: z.object({}) });

  const offers = {
    ring: { description: 'It rings.', match: z.object({}), message: rang },
  } as const;

  interface BellsScope extends Scope {
    readonly name: 'bells';
    readonly tables: object;
    readonly subjects: never;
  }

  const kit = defineFeature<object>()({
    name: 'bells',
    subjects: {},
    migrations: [],
    uses: {
      threads: threads.messages.use({ rang }),
      triggers: threads.triggers.offer<BellsScope, typeof offers>({ offers }),
    },
  });

  const bells = kit.feature({
    operations: {
      'bells.ring': kit.operation({
        description: 'Rings the bells.',
        input: z.object({}),
        output: z.null(),
        impact: () => ({
          changesData: false,
          undoable: true,
          destinations: [],
          widensAccess: false,
        }),
        describe: () => ({ sentence: 'Ring', fields: [] }),
        apply: () => ({ kind: 'done', value: null }),
      }),
    },
  });

  const service = threads.create({
    capability: kernelPorts.capability,
    worker: 'assistant',
    isUserMessage: (id) => id === 'user',
    operationsFor: () => [],
    isKindNamed: () => true,
    wakeLimit: { times: 4 },
  });

  const starting = startTestHost({
    ports: kernelPorts,
    features: [bells],
    services: [service],
  });

  await expect(starting).rejects.toThrow(
    'bells.ring names a trigger and an operation; rename one of them',
  );
});

test('it refuses to start when a trigger delivers a message type its feature never declares', async () => {
  const kernelPorts = createKernelPorts();
  const rang = threads.messages.type({ value: z.object({}) });

  const offers = {
    ring: { description: 'It rings.', match: z.object({}), message: rang },
  } as const;

  interface BellsScope extends Scope {
    readonly name: 'bells';
    readonly tables: object;
    readonly subjects: never;
  }

  const kit = defineFeature<object>()({
    name: 'bells',
    subjects: {},
    migrations: [],
    uses: { triggers: threads.triggers.offer<BellsScope, typeof offers>({ offers }) },
  });

  const service = threads.create({
    capability: kernelPorts.capability,
    worker: 'assistant',
    isUserMessage: (id) => id === 'user',
    operationsFor: () => [],
    isKindNamed: () => true,
    wakeLimit: { times: 4 },
  });

  const starting = startTestHost({
    ports: kernelPorts,
    features: [kit.feature({ operations: {} })],
    services: [service],
  });

  await expect(starting).rejects.toThrow(
    'bells offers bells.ring, whose message type no threads.messages.use() of bells declares',
  );
});

test('it refuses to start when a feature lists two offers of triggers', async () => {
  const kernelPorts = createKernelPorts();
  const rang = threads.messages.type({ value: z.object({}) });

  const offers = {
    ring: { description: 'It rings.', match: z.object({}), message: rang },
  } as const;

  interface BellsScope extends Scope {
    readonly name: 'bells';
    readonly tables: object;
    readonly subjects: never;
  }

  const kit = defineFeature<object>()({
    name: 'bells',
    subjects: {},
    migrations: [],
    uses: {
      threads: threads.messages.use({ rang }),
      first: threads.triggers.offer<BellsScope, typeof offers>({ offers }),
      second: threads.triggers.offer<BellsScope, typeof offers>({ offers }),
    },
  });

  const service = threads.create({
    capability: kernelPorts.capability,
    worker: 'assistant',
    isUserMessage: (id) => id === 'user',
    operationsFor: () => [],
    isKindNamed: () => true,
    wakeLimit: { times: 4 },
  });

  const starting = startTestHost({
    ports: kernelPorts,
    features: [kit.feature({ operations: {} })],
    services: [service],
  });

  await expect(starting).rejects.toThrow('bells lists two offers of triggers; list one');
});
