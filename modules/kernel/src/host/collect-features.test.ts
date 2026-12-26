import { expect, test } from 'bun:test';
import { z } from 'zod';
import { defineFeature } from '../feature-kit/define-feature.ts';
import type { Feature, FeatureParts, OperationMap, Scope, SubjectDecls } from '../types.ts';
import { collectFeatures } from './collect-features.ts';

function setupTest() {
  const noop = defineFeature<object>()({ name: 'any', subjects: {}, migrations: [] }).operation({
    description: 'Does nothing.',
    input: z.object({}),
    output: z.null(),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Do nothing', fields: [] }),
    apply: () => ({ kind: 'done', value: null }),
  });

  const secretSender = defineFeature<object>()({
    name: 'any',
    subjects: {},
    migrations: [],
  }).operation({
    description: 'Pairs a lock and sends its code.',
    input: z.object({ code: z.string() }),
    output: z.null(),
    secret: { input: ['code'] },
    impact: () => ({
      changesData: false,
      undoable: true,
      destinations: [],
      widensAccess: false,
      uses: [],
      price: 0,
    }),
    describe: () => ({ sentence: 'Pair a lock', fields: [] }),
    apply: () => ({ kind: 'done', value: null }),
    send: {
      intent: z.object({}),
      retry: { kind: 'with-key', windowMs: 60_000 },
      attempt: () => Promise.resolve(null),
      record: () => Promise.resolve(),
    },
  });

  return {
    noop,
    secretSender,
    items: {
      name: 'items',
      version: 1,
      kinds: [],
      reset: () => Promise.resolve(),
      apply: () => Promise.resolve(),
      forget: () => Promise.resolve(),
    },
    buildFeature: (
      name: string,
      subjects: SubjectDecls,
      parts: FeatureParts<Scope, OperationMap>,
    ): Feature => defineFeature<object>()({ name, subjects, migrations: [] }).feature(parts),
  };
}

test('it collects every operation with the feature that owns it, and each subject prefix', () => {
  const ctx = setupTest();

  const features = [
    ctx.buildFeature(
      'garden',
      { bed: { shortIDPrefix: 'bed', forget: 'plain' } },
      { operations: { 'garden.sow': ctx.noop } },
    ),
    ctx.buildFeature('shed', {}, { operations: { 'shed.lock-door': ctx.noop } }),
  ];

  expect(collectFeatures(features)).toStrictEqual({
    kind: 'collected',
    operations: new Map([
      [
        'garden.sow',
        {
          name: 'garden.sow',
          feature: 'garden',
          about: null,
          operation: ctx.noop,
          effects: ['garden.sow'],
          outside: null,
          kernelImpact: null,
          storesResult: true,
          broughtBy: null,
        },
      ],
      [
        'shed.lock-door',
        {
          name: 'shed.lock-door',
          feature: 'shed',
          about: null,
          operation: ctx.noop,
          effects: ['shed.lock-door'],
          outside: null,
          kernelImpact: null,
          storesResult: true,
          broughtBy: null,
        },
      ],
    ]),
    shortIDPrefixes: new Map([
      ['kernel.action', 'act'],
      ['kernel.question', 'qst'],
      ['garden.bed', 'bed'],
    ]),
    forgetKinds: new Map([['garden.bed', 'plain']]),
  });
});

test("it accepts a projection that reads the log's record of each erasure", () => {
  const ctx = setupTest();

  const features = [
    ctx.buildFeature(
      'garden',
      {},
      { operations: {}, projections: [{ ...ctx.items, kinds: ['garden.sown', 'events.erased'] }] },
    ),
  ];

  expect(collectFeatures(features)).toMatchObject({ kind: 'collected' });
});

test.each([
  [
    'an uppercase feature name',
    (ctx) => [ctx.buildFeature('Garden', {}, { operations: {} })],
    'name the feature "Garden" in lowercase letters and digits, starting with a letter',
  ],
  [
    'a hyphenated feature name',
    (ctx) => [ctx.buildFeature('my-garden', {}, { operations: {} })],
    'name the feature "my-garden" in lowercase letters and digits, starting with a letter',
  ],
  [
    'the kernel feature name',
    (ctx) => [ctx.buildFeature('kernel', {}, { operations: {} })],
    'the feature name kernel is reserved',
  ],
  [
    'the events feature name',
    (ctx) => [ctx.buildFeature('events', {}, { operations: {} })],
    'the feature name events is reserved',
  ],
  [
    'the sqlite feature name',
    (ctx) => [ctx.buildFeature('sqlite', {}, { operations: {} })],
    'the feature name sqlite is reserved',
  ],
  [
    'the storage feature name',
    (ctx) => [ctx.buildFeature('storage', {}, { operations: {} })],
    'the feature name storage is reserved',
  ],
  [
    'the system feature name',
    (ctx) => [ctx.buildFeature('system', {}, { operations: {} })],
    'the feature name system is reserved',
  ],
  [
    'two features with one name',
    (ctx) => [
      ctx.buildFeature('garden', {}, { operations: {} }),
      ctx.buildFeature('garden', {}, { operations: {} }),
    ],
    'two features are named garden',
  ],
  [
    'a subject with an uppercase name',
    (ctx) => [
      ctx.buildFeature(
        'garden',
        { Bed: { shortIDPrefix: 'bed', forget: 'plain' } },
        { operations: {} },
      ),
    ],
    'name the subject garden.Bed as garden.<subject>, in lowercase words joined by hyphens',
  ],
  [
    'a short ID prefix with a digit',
    (ctx) => [
      ctx.buildFeature(
        'garden',
        { bed: { shortIDPrefix: 'be1', forget: 'plain' } },
        { operations: {} },
      ),
    ],
    'give the subject garden.bed a short ID prefix of three lowercase letters, such as msg',
  ],
  [
    'a short ID prefix of one letter',
    (ctx) => [
      ctx.buildFeature(
        'garden',
        { bed: { shortIDPrefix: 'b', forget: 'plain' } },
        { operations: {} },
      ),
    ],
    'give the subject garden.bed a short ID prefix of three lowercase letters, such as msg',
  ],
  [
    'a short ID prefix of four letters',
    (ctx) => [
      ctx.buildFeature(
        'garden',
        { bed: { shortIDPrefix: 'beds', forget: 'plain' } },
        { operations: {} },
      ),
    ],
    'give the subject garden.bed a short ID prefix of three lowercase letters, such as msg',
  ],
  [
    'an uppercase short ID prefix',
    (ctx) => [
      ctx.buildFeature(
        'garden',
        { bed: { shortIDPrefix: 'Bed', forget: 'plain' } },
        { operations: {} },
      ),
    ],
    'give the subject garden.bed a short ID prefix of three lowercase letters, such as msg',
  ],
  [
    'a short ID prefix with its underscore',
    (ctx) => [
      ctx.buildFeature(
        'garden',
        { bed: { shortIDPrefix: 'be_', forget: 'plain' } },
        { operations: {} },
      ),
    ],
    'give the subject garden.bed a short ID prefix of three lowercase letters, such as msg',
  ],
  [
    'a short ID prefix the kernel holds',
    (ctx) => [
      ctx.buildFeature(
        'garden',
        { bed: { shortIDPrefix: 'act', forget: 'plain' } },
        { operations: {} },
      ),
    ],
    'garden.bed and kernel.action share the short ID prefix act',
  ],
  [
    'two features with one short ID prefix',
    (ctx) => [
      ctx.buildFeature(
        'garden',
        { bed: { shortIDPrefix: 'bed', forget: 'plain' } },
        { operations: {} },
      ),
      ctx.buildFeature(
        'shed',
        { bench: { shortIDPrefix: 'bed', forget: 'plain' } },
        { operations: {} },
      ),
    ],
    'shed.bench and garden.bed share the short ID prefix bed',
  ],
  [
    'an operation with secret fields and a send',
    (ctx) => [ctx.buildFeature('shed', {}, { operations: { 'shed.pair': ctx.secretSender } })],
    "shed.pair keeps secret fields and declares a send; a send's later checks need its input and result whole, so move the secret to the send's own feature store",
  ],
  [
    'an operation outside the feature prefix',
    (ctx) => [ctx.buildFeature('garden', {}, { operations: { 'shed.sow': ctx.noop } })],
    'name the operation shed.sow as garden.<action>, in lowercase words joined by hyphens',
  ],
  [
    'an operation with an uppercase action',
    (ctx) => [ctx.buildFeature('garden', {}, { operations: { 'garden.Sow': ctx.noop } })],
    'name the operation garden.Sow as garden.<action>, in lowercase words joined by hyphens',
  ],
  [
    'an operation with a blank description',
    (ctx) => [
      ctx.buildFeature(
        'garden',
        {},
        { operations: { 'garden.sow': { ...ctx.noop, description: ' ' } } },
      ),
    ],
    'give the operation garden.sow a description, input and output schemas, and impact, describe and apply functions',
  ],
  [
    'a projection kind outside the feature prefix',
    (ctx) => [
      ctx.buildFeature(
        'garden',
        {},
        { operations: {}, projections: [{ ...ctx.items, kinds: ['shed.locked'] }] },
      ),
    ],
    'name the event kind shed.locked of garden as garden.<event>, in lowercase words joined by hyphens',
  ],
  [
    'a projection of a log kind other than its record of each erasure',
    (ctx) => [
      ctx.buildFeature(
        'garden',
        {},
        { operations: {}, projections: [{ ...ctx.items, kinds: ['events.appended'] }] },
      ),
    ],
    'name the event kind events.appended of garden as garden.<event>, in lowercase words joined by hyphens',
  ],
  [
    'two projections with one name',
    (ctx) => [
      ctx.buildFeature('garden', {}, { operations: {}, projections: [ctx.items, ctx.items] }),
    ],
    'garden has two projections named items',
  ],
  [
    'two workers with one name',
    (ctx) => [
      ctx.buildFeature(
        'garden',
        {},
        {
          operations: {},
          workers: [
            { name: 'weeder', everyMs: 1, work: () => Promise.resolve() },
            { name: 'weeder', everyMs: 1, work: () => Promise.resolve() },
          ],
        },
      ),
    ],
    'garden has two workers named weeder',
  ],
  [
    'a worker interval of zero',
    (ctx) => [
      ctx.buildFeature(
        'garden',
        {},
        {
          operations: {},
          workers: [{ name: 'weeder', everyMs: 0, work: () => Promise.resolve() }],
        },
      ),
    ],
    'set everyMs of the worker garden/weeder to a whole number of milliseconds above zero',
  ],
  [
    'a worker back-off of zero',
    (ctx) => [
      ctx.buildFeature(
        'garden',
        {},
        {
          operations: {},
          workers: [{ name: 'weeder', everyMs: 1000, backOffMs: 0, work: () => Promise.resolve() }],
        },
      ),
    ],
    'set backOffMs of the worker garden/weeder to whole numbers of milliseconds above zero',
  ],
  [
    'a longest back-off that is shorter than the first',
    (ctx) => [
      ctx.buildFeature(
        'garden',
        {},
        {
          operations: {},
          workers: [
            {
              name: 'weeder',
              everyMs: 1000,
              backOffMs: { first: 2000, longest: 1000 },
              work: () => Promise.resolve(),
            },
          ],
        },
      ),
    ],
    'set the longest backOffMs of the worker garden/weeder to at least its first',
  ],
  [
    'a worker that goes outside under the name of an operation',
    (ctx) => [
      ctx.buildFeature(
        'garden',
        {},
        {
          operations: { 'garden.water': ctx.noop },
          workers: [
            {
              name: 'water',
              everyMs: 1000,
              reaches: () => [],
              work: () => Promise.resolve(),
            },
          ],
        },
      ),
    ],
    'garden.water names a worker that goes outside and an operation; rename one of them',
  ],
] satisfies [string, (ctx: ReturnType<typeof setupTest>) => Feature[], string][])(
  'it refuses %s',
  (_name, buildFeatures, issue) => {
    const ctx = setupTest();

    expect(collectFeatures(buildFeatures(ctx))).toStrictEqual({ kind: 'refused', issue });
  },
);
