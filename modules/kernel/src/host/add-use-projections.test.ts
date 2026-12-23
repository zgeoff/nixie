import { expect, test } from 'bun:test';
import type { MemoryProjection } from '../core-tier/types.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { buildTestService } from '../test-utils/build-test-service.ts';
import type { Scope } from '../types.ts';
import { addUseProjections } from './add-use-projections.ts';

interface GardenScope extends Scope {
  readonly name: 'garden';
  readonly tables: object;
  readonly subjects: never;
}

test("it adds a service's projection to the feature whose events it keeps", () => {
  const notes = buildTestService({ key: 'notes' });

  const garden = defineFeature<object>()({
    name: 'garden',
    subjects: {},
    migrations: [],
    uses: { notes: notes.buildUse<GardenScope>() },
  }).feature({ operations: {} });

  const index: MemoryProjection = {
    name: 'notes.garden',
    kinds: ['garden.planted'],
    apply: () => {},
    forget: () => {},
    clear: () => {},
  };

  const added = addUseProjections(
    [
      {
        ...notes.service,
        inMemory: (uses) =>
          uses.map((installed) => ({ feature: installed.feature, projection: index })),
      },
    ],
    {
      kind: 'collected',
      owners: [garden],
      uses: new Map([['notes', [{ feature: 'garden', use: notes.buildUse() }]]]),
      rowNames: [],
    },
  );

  expect(added.map((feature) => feature.inMemory)).toStrictEqual([[index]]);
});
