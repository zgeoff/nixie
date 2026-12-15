import { expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Validator } from '@cfworker/json-schema';
import { buildRulesJSONSchema } from './build-rules-json-schema';

function setupTest() {
  const validator = new Validator(buildRulesJSONSchema(), '2020-12', false);

  return { validate: (data: unknown) => validator.validate(data) };
}

test('it matches the committed definitions-rules.schema.json', async () => {
  const committed = await readFile(
    join(import.meta.dir, '..', '..', 'definitions-rules.schema.json'),
    'utf8',
  );

  expect(`${JSON.stringify(buildRulesJSONSchema(), null, 2)}\n`).toBe(committed);
});

test.each([
  [
    'an allow for a domain',
    'allow-mail-to-team:\n  outcome: allow\n  tools: [mail.send]\n  destinations: ["*@example.com"]\n',
  ],
  [
    'an ask with a check',
    'ask-mail-attachments:\n  outcome: ask\n  checks:\n    - { arg: attachments, op: matches, value: "*" }\n',
  ],
  [
    'an ask on a list of models',
    'ask-off-claude:\n  outcome: ask\n  checks:\n    - { arg: model, op: in, value: [glm, sol] }\n',
  ],
  [
    'tasks and the context task',
    'ask-triage:\n  outcome: ask\n  contexts: [task]\n  tasks: [inbox-triage]\n',
  ],
  [
    'an except block',
    'ask-deletes:\n  outcome: ask\n  effects: [delete]\n  except:\n    - { tasks: [tidy-downloads], tools: [files.delete] }\n',
  ],
  ['a deny on effects', 'deny-device:\n  outcome: deny\n  effects: [device]\n'],
])('it accepts a rules file with %s', (_label, text) => {
  const ctx = setupTest();
  const result = ctx.validate(Bun.YAML.parse(text));

  expect(result.errors).toStrictEqual([]);
});

test.each([
  ['an unknown field', 'allow-reads:\n  outcome: allow\n  effect: [read]\n', '/allow-reads'],
  ['the retired note effect', 'draft:\n  outcome: allow\n  effects: [note]\n', '/draft/effects/0'],
  [
    'an unknown effect',
    'allow-reads:\n  outcome: allow\n  effects: [teleport]\n',
    '/allow-reads/effects/0',
  ],
  ['an ID with capitals', 'Allow-Reads:\n  outcome: allow\n', ''],
  [
    'the retired field definitions',
    'ask-triage:\n  outcome: ask\n  definitions: [inbox-triage]\n',
    '/ask-triage',
  ],
  [
    'the retired context job',
    'ask-triage:\n  outcome: ask\n  contexts: [job]\n',
    '/ask-triage/contexts/0',
  ],
  [
    'an empty except block',
    'ask-deletes:\n  outcome: ask\n  except:\n    - {}\n',
    '/ask-deletes/except/0',
  ],
  ['no outcome', 'allow-reads:\n  effects: [read]\n', '/allow-reads'],
  [
    'a mandate rule without an expiry',
    'allow-invites:\n  outcome: allow\n  tools: [calendar.invite]\n  mandate: invites-today\n',
    '/allow-invites',
  ],
])('it refuses a rules file with %s', (_label, text, instancePath) => {
  const ctx = setupTest();
  const result = ctx.validate(Bun.YAML.parse(text));

  expect(result.errors).toContainEqual(
    expect.objectContaining({ instanceLocation: `#${instancePath}` }),
  );
});
