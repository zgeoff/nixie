import { expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Validator } from '@cfworker/json-schema';
import { buildManifestJSONSchema } from './build-manifest-json-schema';

function setupTest() {
  const validator = new Validator(buildManifestJSONSchema(), '2020-12', false);

  return { validate: (data: unknown) => validator.validate(data) };
}

test('it matches the committed definitions-manifest.schema.json', async () => {
  const committed = await readFile(
    join(import.meta.dir, '..', '..', 'definitions-manifest.schema.json'),
    'utf8',
  );

  expect(`${JSON.stringify(buildManifestJSONSchema(), null, 2)}\n`).toBe(committed);
});

test('it builds the same schema from the same manifest schema', () => {
  expect(buildManifestJSONSchema()).toStrictEqual(buildManifestJSONSchema());
});

test.each([
  ['format 3, which this release writes', 'format: 3\n'],
  ['format 3 and a skill list', 'format: 3\nskills:\n  - triage\n  - travel\n'],
  [
    'format 3 and a prompts map',
    'format: 3\nprompts:\n  compaction:\n    safety: prompts/writer.md\n    _template: "{{ parts.safety }}"\n',
  ],
  ['format 2, which the release before writes', 'format: 2\n'],
  ['format 2 and a prompts map, which format 2 ignores', 'format: 2\nprompts: 5\n'],
  ['a key the seed does not read', 'format: 3\nname: mine\n'],
])('it accepts a manifest with %s', (_label, manifest) => {
  const ctx = setupTest();
  const result = ctx.validate(Bun.YAML.parse(manifest));

  expect(result.errors).toStrictEqual([]);
});

test.each([
  ['format 8, which a newer release writes', 'format: 8\n', '/format'],
  ['format 1, which two releases back wrote', 'format: 1\n', '/format'],
  ['format 0', 'format: 0\n', '/format'],
  ['a text format', 'format: one\n', '/format'],
  ['a fractional format', 'format: 1.5\n', '/format'],
  ['no format', 'name: mine\n', ''],
  ['format 2 and a skill list that is not a list', 'format: 2\nskills: triage\n', '/skills'],
  ['format 2 and a skill name that is not text', 'format: 2\nskills:\n  - 5\n', '/skills/0'],
  [
    'format 3 and an unknown prompt',
    'format: 3\nprompts:\n  greeter:\n    safety: prompts/greeter.md\n',
    '/prompts',
  ],
  [
    'format 3 and an unknown part',
    'format: 3\nprompts:\n  session:\n    tone: prompts/tone.md\n',
    '/prompts/session',
  ],
  [
    'format 3 and a part that is not a file path',
    'format: 3\nprompts:\n  session:\n    safety: 5\n',
    '/prompts/session/safety',
  ],
])('it refuses a manifest with %s', (_label, manifest, instancePath) => {
  const ctx = setupTest();
  const result = ctx.validate(Bun.YAML.parse(manifest));

  expect(result.errors).toPartiallyContain({ instanceLocation: `#${instancePath}` });
});
