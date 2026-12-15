import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { findConfigProblem } from './find-config-problem.ts';
import { readConfigMapConfig } from './read-config-map-config.ts';

test.each(['compose', 'kubernetes'])(
  'it ships a loop profile for conversation and task in %s',
  async (kind) => {
    const file = join(import.meta.dir, '../../deploy', kind, 'config.yaml');

    const text = await Bun.file(file).text();

    const source: unknown = Bun.YAML.parse(text);
    const config = kind === 'kubernetes' ? readConfigMapConfig(source) : source;

    const profile = {
      type: 'object',
      required: ['api', 'context_window'],
      properties: {
        api: { const: 'anthropic-messages' },
        context_window: { type: 'integer', minimum: 1 },
        auth_header: false,
        harness: false,
      },
    };

    const schema = {
      type: 'object',
      required: ['models'],
      properties: {
        models: {
          type: 'object',
          required: ['profiles', 'roles'],
          properties: {
            profiles: { type: 'object', required: ['chat'], properties: { chat: profile } },
            roles: { const: { conversation: 'chat' } },
          },
        },
      },
    };

    const problem = findConfigProblem(schema, config);

    expect(problem).toBeNull();
  },
);
