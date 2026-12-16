import { feature, operation } from '@heynixie/core';
import { z } from 'zod';

// A feature with one write that keeps each written label, for tests that need a leaf to plan.
export function buildTestFeature<const N extends string>(name: N) {
  const written: string[] = [];

  const write = operation({
    help: 'Write a label',
    example: { label: 'seed tray' },
    input: z.object({ label: z.string() }),
    output: z.object({ count: z.number() }),
    run: (input) => {
      written.push(input.label);

      return { count: written.length };
    },
  });

  return Object.assign(feature(name, `The ${name} labels`, { write }), { written });
}
