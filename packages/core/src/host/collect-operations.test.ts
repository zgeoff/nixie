import { expect, test } from 'bun:test';
import type { AnyFeature, Operation, Projection } from '../types.ts';
import { collectOperations } from './collect-operations.ts';

function setupTest() {
  const noop = {
    parse: (input) => ({ kind: 'valid', input }),
    run: () => null,
  } satisfies Operation<unknown, null>;

  const items: Projection = {
    owner: 'garden',
    name: 'items',
    version: '1',
    kinds: [],
    reset: () => {},
    apply: () => {},
    forget: () => {},
  };

  return { noop, items };
}

test("it accepts a projection that reads the log's record of each erasure", () => {
  const ctx = setupTest();

  const features: AnyFeature[] = [
    { name: 'garden', projections: [{ ...ctx.items, kinds: ['garden.sown', 'events.erased'] }] },
  ];

  expect(collectOperations(features, [])).toStrictEqual({
    kind: 'collected',
    operations: new Map(),
  });
});

test('it collects every operation with the feature that owns it', () => {
  const ctx = setupTest();

  const features: AnyFeature[] = [
    { name: 'garden', operations: { 'garden.sow': ctx.noop } },
    { name: 'shed', operations: { 'shed.lock-door': ctx.noop } },
  ];

  const collected = collectOperations(features, ['garden.sow']);

  expect(collected).toStrictEqual({
    kind: 'collected',
    operations: new Map([
      ['garden.sow', { feature: 'garden', operation: ctx.noop }],
      ['shed.lock-door', { feature: 'shed', operation: ctx.noop }],
    ]),
  });
});

test.each([
  [
    'an uppercase feature name',
    () => [{ name: 'Garden' }],
    'name the feature "Garden" in lowercase letters and digits, starting with a letter',
  ],
  [
    'a hyphenated feature name',
    () => [{ name: 'my-garden' }],
    'name the feature "my-garden" in lowercase letters and digits, starting with a letter',
  ],
  ['a reserved feature name', () => [{ name: 'core' }], 'the feature name core is reserved'],
  ['the events feature name', () => [{ name: 'events' }], 'the feature name events is reserved'],
  [
    'two features with one name',
    () => [{ name: 'garden' }, { name: 'garden' }],
    'two features are named garden',
  ],
  [
    'a schema owned by another name',
    () => [{ name: 'garden', schema: { owner: 'shed', revisions: [] } }],
    'set the schema owner of garden to garden, not shed',
  ],
  [
    'an operation outside the feature prefix',
    (ctx) => [{ name: 'garden', operations: { 'shed.sow': ctx.noop } }],
    'name the operation shed.sow as garden.<action>, in lowercase words joined by hyphens',
  ],
  [
    'an operation with an uppercase action',
    (ctx) => [{ name: 'garden', operations: { 'garden.Sow': ctx.noop } }],
    'name the operation garden.Sow as garden.<action>, in lowercase words joined by hyphens',
  ],
  [
    'a projection owned by another name',
    (ctx) => [{ name: 'garden', projections: [{ ...ctx.items, owner: 'shed' }] }],
    'set the owner of the projection items to garden, not shed',
  ],
  [
    'a projection kind outside the feature prefix',
    (ctx) => [{ name: 'garden', projections: [{ ...ctx.items, kinds: ['shed.locked'] }] }],
    'name the event kind shed.locked of garden as garden.<event>, in lowercase words joined by hyphens',
  ],
  [
    'a projection of a log kind other than its record of each erasure',
    (ctx) => [{ name: 'garden', projections: [{ ...ctx.items, kinds: ['events.appended'] }] }],
    'name the event kind events.appended of garden as garden.<event>, in lowercase words joined by hyphens',
  ],
  [
    'two workers with one name',
    () => [
      {
        name: 'garden',
        workers: [
          { name: 'weeder', everyMs: 1, run: async () => {} },
          { name: 'weeder', everyMs: 1, run: async () => {} },
        ],
      },
    ],
    'garden has two workers named weeder',
  ],
  [
    'a worker interval of zero',
    () => [{ name: 'garden', workers: [{ name: 'weeder', everyMs: 0, run: async () => {} }] }],
    'set everyMs of the worker garden/weeder to a whole number of milliseconds above zero',
  ],
] satisfies [string, (ctx: ReturnType<typeof setupTest>) => AnyFeature[], string][])(
  'it refuses %s',
  (_name, buildFeatures, issue) => {
    const ctx = setupTest();

    expect(collectOperations(buildFeatures(ctx), [])).toStrictEqual({ kind: 'refused', issue });
  },
);

test('it refuses a policy rule for an operation no feature declares', () => {
  const ctx = setupTest();
  const features: AnyFeature[] = [{ name: 'garden', operations: { 'garden.sow': ctx.noop } }];

  expect(collectOperations(features, ['garden.harvest'])).toStrictEqual({
    kind: 'refused',
    issue: 'the policy has a rule for garden.harvest, which no feature declares',
  });
});
