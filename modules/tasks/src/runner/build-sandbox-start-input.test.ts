import { expect, test } from 'bun:test';
import { deriveJSONSchema } from '@heynixie/tools/definition';
import { buildMockTaskStartBounds } from '../test-utils/build-mock-task-start-bounds';
import { buildSandboxStartInput } from './build-sandbox-start-input';

test.each([
  {
    name: 'both meters have a default and a max',
    limits: { default: { turns: 25, dollars: 2 }, max: { turns: 100, dollars: 10 } },
    description:
      'The most turns and model spend the task may use. Leave it out for 25 turns and $2, with no limit on one that has no default. You can set at most 100 turns and $10.',
  },
  {
    name: 'neither meter has a default or a max',
    limits: { default: { turns: null, dollars: null }, max: { turns: null, dollars: null } },
    description:
      'The most turns and model spend the task may use. Leave it out for no limit on either.',
  },
  {
    name: 'only the turns have a default, and only the dollars have a max',
    limits: { default: { turns: 30, dollars: null }, max: { turns: null, dollars: 5 } },
    description:
      'The most turns and model spend the task may use. Leave it out for 30 turns, with no limit on one that has no default. You can set at most $5.',
  },
])('it describes the limits of a start when $name', (row) => {
  const input = deriveJSONSchema(
    buildSandboxStartInput(buildMockTaskStartBounds({ limits: row.limits })),
    'input',
  );

  expect(input).toMatchObject({ properties: { limits: { description: row.description } } });
});
