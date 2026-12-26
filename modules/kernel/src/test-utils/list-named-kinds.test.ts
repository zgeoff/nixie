import { expect, test } from 'bun:test';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { listNamedKinds } from './list-named-kinds.ts';

test("it lists the kinds of the kernel and of a feature's projections and workers once each", () => {
  const kit = defineFeature()({ name: 'garden', subjects: {}, migrations: [] });

  const garden = kit.feature({
    operations: {},
    projections: [
      kit.projection({
        name: 'beds',
        version: 1,
        kinds: ['garden.planted'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      }),
    ],
    inMemory: [
      {
        name: 'names',
        kinds: ['garden.named'],
        apply: () => {},
        forget: () => {},
        clear: () => {},
      },
    ],
    workers: [
      kit.worker({
        name: 'water',
        everyMs: 1000,
        wakesOn: { kinds: ['garden.planted'] },
        work: () => Promise.resolve(),
      }),
    ],
  });

  const kinds = listNamedKinds({ features: [garden] });

  expect({
    garden: kinds.filter((kind) => kind.startsWith('garden.')),
    hasKernel: kinds.includes('kernel.action-started'),
  }).toStrictEqual({ garden: ['garden.named', 'garden.planted'], hasKernel: true });
});
