import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { buildConfigSchema } from './build-config-schema.ts';

test('it matches the committed config.schema.json, which bun run config:schema writes', async () => {
  const committed: unknown = await Bun.file(
    join(import.meta.dir, '..', '..', 'config.schema.json'),
  ).json();

  expect(committed).toStrictEqual(buildConfigSchema());
});

test('it describes each shape of setting, and marks any other key', () => {
  expect(buildConfigSchema()).toMatchObject({
    additionalProperties: false,
    properties: {
      owner_name: { description: 'The name the model calls you.', type: ['string', 'null'] },
      port: { type: ['integer', 'null'] },
      compaction_threshold: { type: ['number', 'null'] },
      egress_deny: { type: ['array', 'null'], items: { type: 'string' } },
      home_models: { type: ['array', 'null'], items: { type: 'object' } },
      mcp_tool_overrides: { type: ['object', 'null'] },
    },
  });
});
