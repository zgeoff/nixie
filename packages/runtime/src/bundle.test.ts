import { expect, expectTypeOf, test } from 'bun:test';
import type { App } from '@heynixie/core';
import { assemblePlan } from './assemble-plan.ts';
import { bundle } from './bundle.ts';
import { plan } from './plan.ts';
import { buildTestFeature } from './test-utils/build-test-feature.ts';

type ClientOf<A> = A extends App<infer C> ? C : never;

interface LabelInput {
  label: string;
}

function setupTest() {
  const store = { close: () => null };

  return {
    readIndex: (features: Parameters<typeof plan>[0]['features']) =>
      assemblePlan(plan({ store, policy: () => 'allow', features }))
        .forActor({ id: 'ada', role: 'owner' })
        .execute.index.map((entry) => entry.feature),
  };
}

test('it gives the same leaves for flat, reordered and nested parts', () => {
  const ctx = setupTest();
  const shelf = buildTestFeature('shelf');
  const lamp = buildTestFeature('lamp');
  const nested = bundle({ features: [bundle({ features: [shelf] }), lamp] });
  const indexes = [[shelf, lamp], [lamp, shelf], [nested]].map((parts) => ctx.readIndex(parts));

  expect(indexes).toStrictEqual([
    ['lamp', 'shelf'],
    ['lamp', 'shelf'],
    ['lamp', 'shelf'],
  ]);
});

test('it assembles once a leaf that several bundles share', () => {
  const ctx = setupTest();
  const shelf = buildTestFeature('shelf');
  const left = bundle({ features: [shelf] });
  const right = bundle({ features: [bundle({ features: [shelf] })] });

  expect(ctx.readIndex([left, right, shelf])).toStrictEqual(['shelf']);
});

test.each([
  { order: 'first then second', inner: 0, outer: 1 },
  { order: 'second then first', inner: 1, outer: 0 },
])('it rejects two different leaves named shelf in the order $order', (row) => {
  const pair = [buildTestFeature('shelf'), buildTestFeature('shelf')];
  const inner = bundle({ features: pair.slice(row.inner, row.inner + 1) });
  const outer = pair.slice(row.outer, row.outer + 1);

  expect(() => bundle({ features: [inner, ...outer] })).toThrow(
    'different features share the name shelf',
  );
});

test('it registers every leaf of a bundle with no exports and exports nothing', () => {
  const ctx = setupTest();
  const quiet = bundle({ features: [buildTestFeature('shelf'), buildTestFeature('lamp')] });

  expect({ exports: quiet.exports, index: ctx.readIndex([quiet]) }).toStrictEqual({
    exports: {},
    index: ['lamp', 'shelf'],
  });
});

test('it plans a bundle written as a plain record', () => {
  const ctx = setupTest();
  const record = { features: [buildTestFeature('shelf')], exports: { size: 3 } } as const;

  expect(ctx.readIndex([record])).toStrictEqual(['shelf']);
});

test('it shows a bundle as frozen plain data of its leaves and exports', () => {
  const shelf = buildTestFeature('shelf');
  const value = bundle({ features: [shelf], exports: { size: 3 } });

  expect({ value, frozen: Object.isFrozen(value) }).toStrictEqual({
    value: { features: [shelf], exports: { size: 3 } },
    frozen: true,
  });
});

test('it types the client from every leaf and keeps a child export out of its parent', () => {
  const shelf = buildTestFeature('shelf');
  const lamp = buildTestFeature('lamp');
  const child = bundle({ features: [lamp], exports: { watts: 40 } });
  const parent = bundle({ features: [shelf, child], exports: { room: 'shed' } });

  const app = assemblePlan(
    plan({ store: { close: () => null }, policy: () => 'allow', features: [parent] }),
  );

  expectTypeOf<ClientOf<typeof app>['lamp']['write']>().toEqualTypeOf<
    (input: LabelInput) => Promise<{ count: number }>
  >();

  expectTypeOf(parent.exports).toEqualTypeOf<{ readonly room: 'shed' }>();
  expectTypeOf(parent.exports).not.toHaveProperty('watts');
  expectTypeOf<ClientOf<typeof app>['shelf']>().not.toHaveProperty('remove');

  expect(Object.keys(parent.exports)).toStrictEqual(['room']);
});
