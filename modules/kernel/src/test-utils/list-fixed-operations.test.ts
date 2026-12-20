import { expect, test } from 'bun:test';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { KERNEL_OPERATION_FACTS } from '../kernel-ops/constants.ts';
import { buildStall } from './build-market.ts';
import { listFixedOperations } from './list-fixed-operations.ts';

test('it keeps a fixed operation that a brought feature also names, and leaves out the rest of what is brought', () => {
  const kit = defineFeature<object>()({ name: 'grove', subjects: {}, migrations: [] });

  const grove = kit.feature({
    operations: {},
    features: () => [buildStall({ name: 'orchard', words: ['read', 'pick'] })],
    usableBy: ['you'],
  });

  const listed = listFixedOperations([buildStall({ name: 'orchard', words: ['read'] }), grove]);

  expect(listed).toStrictEqual([
    'orchard.read',
    ...KERNEL_OPERATION_FACTS.map((facts) => facts.operation),
  ]);
});
