import { expect, test } from 'bun:test';
import { parseConfigFile } from './parse-config-file.ts';

test('it reads each key as the variable it stands for', () => {
  const read = parseConfigFile(`
# the shed's own machine
owner_zone: Europe/Lisbon
port: 8080
model_sees_pictures: yes
egress_deny:
  - 198.51.100.0/24
  - 192.0.2.9
owner_name:
`);

  expect(read).toStrictEqual({
    given: {
      NIXIE_OWNER_ZONE: 'Europe/Lisbon',
      NIXIE_PORT: '8080',
      NIXIE_MODEL_SEES_PICTURES: 'yes',
      NIXIE_EGRESS_DENY: '198.51.100.0/24,192.0.2.9',
    },
    refusals: [],
  });
});

test.each([
  ['is empty', ''],
  ['holds only comments', '# nothing yet\n'],
])('it reads no setting from a file that %s', (_name, text) => {
  expect(parseConfigFile(text)).toStrictEqual({ given: {}, refusals: [] });
});

test.each([
  ['a list', '- owner_zone\n', 'the settings file must hold keys, such as owner_zone: UTC'],
  ['one text', 'spade\n', 'the settings file must hold keys, such as owner_zone: UTC'],
  ['broken YAML', 'owner_zone: [spade\n', 'the settings file is not valid YAML'],
])('it refuses a file that holds %s, and quotes nothing of it', (_name, text, refusal) => {
  expect(parseConfigFile(text)).toStrictEqual({
    given: {},
    refusals: [`refused bad-config: ${refusal}`],
  });
});

test.each([
  ['a misspelt key', 'owner_zon: UTC', 'setting named owner_zon'],
  ['a key in capitals', 'Owner_Zone: UTC', 'setting named Owner_Zone'],
  ["a variable's full name", 'NIXIE_OWNER_ZONE: UTC', 'setting named NIXIE_OWNER_ZONE'],
  ['the key that would name another file', 'config_path: /spade.yaml', 'setting named config_path'],
  ['a key that looks like a secret', 'spade-0123456789: UTC', 'such setting'],
])('it refuses %s', (_name, text, named) => {
  expect(parseConfigFile(text)).toStrictEqual({
    given: {},
    refusals: [`refused unknown-setting: nixie reads no ${named} from the settings file`],
  });
});

test.each([
  ['a number for text', 'owner_name: 1234', 'owner_name', 'must be text, so put quotes around it'],
  ['a boolean for text', 'owner_name: true', 'owner_name', 'must be text, so put quotes around it'],
  ['text for a number', 'port: "8080"', 'port', 'must be a number'],
  ['text for a list', 'egress_deny: 192.0.2.9', 'egress_deny', 'must be a list of texts'],
  ['a list of numbers', 'egress_deny: [7]', 'egress_deny', 'must be a list of texts'],
])('it refuses %s, and keeps the other settings', (_name, line, key, expected) => {
  expect(parseConfigFile(`owner_zone: UTC\n${line}\n`)).toStrictEqual({
    given: { NIXIE_OWNER_ZONE: 'UTC' },
    refusals: [`refused bad-setting: ${key} in the settings file ${expected}`],
  });
});
