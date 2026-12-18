import { expect, test } from 'bun:test';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { collectCauseTypes } from './collect-cause-types.ts';

test("#collectCauseTypes gives the kernel's types and those of each installed owner", () => {
  const kit = defineFeature<Record<string, never>>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'b' } },
    migrations: [],
  });

  const types = collectCauseTypes([kit.feature({ operations: {} })]);

  expect(types).toContain('garden.bed');
  expect(types).toContain('kernel.action');
  expect(types).not.toContain('garden.plot');
});
