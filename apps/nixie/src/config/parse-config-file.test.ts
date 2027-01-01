import { expect, test } from 'bun:test';
import { parseConfigFile } from './parse-config-file.ts';

test('it reads each key as the variable it stands for', () => {
  const read = parseConfigFile(`
# the shed's own machine
owner_zone: Europe/Lisbon
port: 8080
compaction_threshold: 0.8
request_copies: off
approvals_defer_evening_at: 18:00
egress_deny:
  - 198.51.100.0/24
  - 192.0.2.9
mcp_tool_overrides:
  garden.water:
    changes_data: true
owner_name:
`);

  expect(read).toStrictEqual({
    given: {
      NIXIE_OWNER_ZONE: 'Europe/Lisbon',
      NIXIE_PORT: '8080',
      NIXIE_COMPACTION_THRESHOLD: '0.8',
      NIXIE_REQUEST_COPIES: 'off',
      NIXIE_APPROVALS_DEFER_EVENING_AT: '18:00',
      NIXIE_EGRESS_DENY: '198.51.100.0/24,192.0.2.9',
      NIXIE_MCP_TOOL_OVERRIDES: '{"garden.water":{"changes_data":true}}',
    },
    refusals: [],
    unknownKeys: [],
  });
});

test.each([
  ['is empty', ''],
  ['holds only comments', '# nothing yet\n'],
])('it reads no setting from a file that %s', (_name, text) => {
  expect(parseConfigFile(text)).toStrictEqual({ given: {}, refusals: [], unknownKeys: [] });
});

test.each([
  ['a list', '- owner_zone\n', 'the settings file must hold keys, such as owner_zone: UTC'],
  ['one text', 'spade\n', 'the settings file must hold keys, such as owner_zone: UTC'],
  ['broken YAML', 'owner_zone: [spade\n', 'the settings file is not valid YAML'],
])('it refuses a file that holds %s, and quotes nothing of it', (_name, text, refusal) => {
  expect(parseConfigFile(text)).toStrictEqual({
    given: {},
    refusals: [`refused bad-config: ${refusal}`],
    unknownKeys: [],
  });
});

test.each([
  ['a misspelt key', 'owner_zon'],
  ['a key in capitals', 'Owner_Zone'],
  ["a variable's full name", 'NIXIE_OWNER_ZONE'],
  ['the key that would name another file', 'config_path'],
  ['the old model key file', 'model_key_path'],
])('it lists %s as unknown, and reads the other settings', (_name, key) => {
  expect(parseConfigFile(`${key}: marker-larkspur\nport: 80\n`)).toStrictEqual({
    given: { NIXIE_PORT: '80' },
    refusals: [],
    unknownKeys: [{ key }],
  });
});

test.each(['backup_dir', 'backup_every'])(
  'it lists %s of an earlier release as unknown, and says that scheduled backups stopped',
  (key) => {
    expect(parseConfigFile(`${key}: marker-larkspur\nport: 80\n`)).toStrictEqual({
      given: { NIXIE_PORT: '80' },
      refusals: [],
      unknownKeys: [{ key, hint: expect.stringMatching(/^scheduled backups have stopped, /u) }],
    });
  },
);

test.each([
  ['a number for text', 'owner_name: 1234', 'owner_name', 'must be text, so put quotes around it'],
  ['a boolean for text', 'owner_name: true', 'owner_name', 'must be text, so put quotes around it'],
  ['text for a whole number', 'port: "8080"', 'port', 'must be a number'],
  ['text for a number', 'key_warn_days: "3"', 'key_warn_days', 'must be a number'],
  ['text for a list', 'egress_deny: 192.0.2.9', 'egress_deny', 'must be a list of texts'],
  ['a list of numbers', 'egress_deny: [7]', 'egress_deny', 'must be a list of texts'],
  ['a list for a mapping', 'mcp_tool_overrides: []', 'mcp_tool_overrides', 'must be a mapping'],
])('it refuses %s, and keeps the other settings', (_name, line, key, expected) => {
  expect(parseConfigFile(`owner_zone: UTC\n${line}\n`)).toStrictEqual({
    given: { NIXIE_OWNER_ZONE: 'UTC' },
    refusals: [`refused bad-setting: ${key} in the settings file ${expected}`],
    unknownKeys: [],
  });
});

test('it refuses the retired wake_after key with its hint', () => {
  expect(parseConfigFile('wake_after: 15m\n')).toStrictEqual({
    given: {},
    refusals: [
      'refused bad-setting: wake_after in the settings file has been replaced by a heartbeat on each thread: remove this setting, start nixie, then set Heartbeat under Options in the thread',
    ],
    unknownKeys: [],
  });
});
