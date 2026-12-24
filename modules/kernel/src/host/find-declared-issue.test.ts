import { expect, test } from 'bun:test';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { findDeclaredIssue } from './find-declared-issue.ts';

function setupTest() {
  const kit = defineFeature<object>()({ name: 'shed', subjects: {}, migrations: [] });

  const parts = {
    description: 'Runs a tool.',
    input: z.object({ tool: z.string(), turns: z.number(), at: z.string().optional() }),
    output: z.null(),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Run a tool.', fields: [] }),
    apply: () => done(null),
  };

  // An operation typed loosely, as one that a feature brings while nixie runs is.
  const loose: Record<string, 'exact' | 'first-words' | 'any'> = { ladder: 'any' };

  return {
    operations: {
      'nothing declared': kit.operation(parts),
      'its own kind and fitting pins': kit.operation({
        ...parts,
        recordsUse: ['shed.used'],
        pins: { tool: 'first-words', turns: 'any', at: 'first-words' },
      }),
      'a pin on a missing argument': kit.operation({ ...parts, pins: loose }),
      'the first words of a number': kit.operation({ ...parts, pins: { turns: 'first-words' } }),
      'secret fields it has': kit.operation({
        ...parts,
        output: z.object({ token: z.string() }).nullable(),
        secret: { input: ['tool'], output: ['token'] },
      }),
      'a secret field that its schema renames': kit.operation({
        ...parts,
        input: z.object({ key: z.string() }).transform((input) => ({ code: input.key })),
        secret: { input: ['code'] },
      }),
    },
  };
}

test.each([
  { name: 'nothing declared', issue: null },
  { name: 'its own kind and fitting pins', issue: null },
  {
    name: 'a pin on a missing argument',
    issue: "shed.run pins ladder, which its input doesn't have",
  },
  {
    name: 'the first words of a number',
    issue: 'shed.run pins turns by its first words, which only a text argument has',
  },
  { name: 'secret fields it has', issue: null },
  {
    name: 'a secret field that its schema renames',
    issue: "shed.run marks code as secret, which its input doesn't have",
  },
] as const)('it says what is wrong with $name', (row) => {
  const ctx = setupTest();

  expect(findDeclaredIssue('shed', 'shed.run', ctx.operations[row.name])).toStrictEqual(row.issue);
});
