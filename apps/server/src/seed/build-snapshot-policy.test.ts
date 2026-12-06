import { expect, test } from 'bun:test';
import { defineTool } from '@heynixie/tools/definition';
import { z } from 'zod';
import { buildSnapshotPolicy } from './build-snapshot-policy';

test('it lists each rule and each tool declaration in plain JSON', () => {
  const policy = buildSnapshotPolicy(
    [
      {
        id: 'slice1.queue-check',
        revision: 1,
        rule: { id: 'slice1.queue-check', outcome: 'allow', tools: ['actions.log'] },
      },
    ],
    [
      defineTool({
        name: 'web.fetch',
        description: 'Fetches one page.',
        input: z.looseObject({}),
        output: z.looseObject({}),
        declaration: {
          effects: ['fetch'],
          destinations: [],
          amount: null,
          content: [],
          results: { text: 'untrusted' },
        },
        execution: 'direct',
        run: () => Promise.reject(new Error('unused')),
      }),
    ],
    { prompt: 'sha256:aa', profile: 'checker-direct' },
  );

  expect(policy).toStrictEqual({
    rules: [
      {
        id: 'slice1.queue-check',
        revision: 1,
        sentence: '**Allow** `actions.log`.',
        rule: { id: 'slice1.queue-check', outcome: 'allow', tools: ['actions.log'] },
      },
    ],
    tools: [
      {
        name: 'web.fetch',
        effects: ['fetch'],
        destinations: [],
        amount: null,
        content: [],
        results: { text: 'untrusted' },
      },
    ],
    places: [],
    consent: { prompt: 'sha256:aa', profile: 'checker-direct' },
  });
});
