import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import type { AnyFeature, AnyOperation } from '../types.ts';

// A feature whose every operation says hello.
export function buildStall(name: string, words: readonly string[], toolName?: string): AnyFeature {
  const kit = defineFeature<object>()({ name, subjects: {}, migrations: [] });

  const greet: AnyOperation = kit.operation({
    description: 'Says hello.',
    ...(toolName === undefined ? {} : { toolName }),
    input: z.object({}),
    output: z.string(),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Say hello', fields: [] }),
    apply: () => done('hello'),
  });

  return kit.feature({
    operations: Object.fromEntries(words.map((word) => [`${name}.${word}`, greet])),
  });
}
