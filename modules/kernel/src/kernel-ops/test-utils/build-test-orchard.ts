import { defineFeature } from '../../feature-kit/define-feature.ts';

interface OrchardOptions {
  readonly isForgetBroken: boolean;
}

// A feature with one projection, whose forget throws when the test breaks it.
export function buildTestOrchard(options: OrchardOptions) {
  const kit = defineFeature<object>()({
    name: 'orchard',
    subjects: { tree: { shortIDPrefix: 'tre' } },
    migrations: [],
  });

  const trees = kit.projection({
    name: 'trees',
    version: 1,
    kinds: ['orchard.planted'],
    reset: () => Promise.resolve(),
    apply: () => Promise.resolve(),
    forget: () =>
      options.isForgetBroken ? Promise.reject(new Error('no such tree')) : Promise.resolve(),
  });

  return kit.feature({ operations: {}, projections: [trees] });
}
