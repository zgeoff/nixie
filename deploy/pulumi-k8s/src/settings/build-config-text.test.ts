import { expect, test } from 'bun:test';
import { YAML } from 'bun';
import { buildConfigText } from './build-config-text.ts';

test('it writes each setting, and the path of each secret file, as nixie reads them', () => {
  const text = buildConfigText(
    {
      origin: 'https://nixie.example.com',
      owner_name: '1234: # not a comment',
      model_context_window: 32_000,
      egress_deny: ['203.0.113.0/24', '198.51.100.7'],
      home_models: [{ id: 'attic', model: 'moss-7b', sees_pictures: false }],
    },
    ['impd_token_path'],
    {},
  );

  expect(YAML.parse(text)).toStrictEqual({
    origin: 'https://nixie.example.com',
    owner_name: '1234: # not a comment',
    model_context_window: 32_000,
    egress_deny: ['203.0.113.0/24', '198.51.100.7'],
    home_models: [{ id: 'attic', model: 'moss-7b', sees_pictures: false }],
    impd_token_path: '/run/secrets/impd-token',
  });
});

test.each([
  { key: 'port', value: 9090 },
  { key: 'data_path', value: '/data/other.db' },
  { key: 'root_key_path', value: '/run/secrets/other' },
  { key: 'backup_dir', value: '/data/other' },
  { key: 'files_dir', value: '/data/docs' },
])('it refuses a conflicting $key without repeating the value', (row) => {
  const deployment = { backup: { environment: {} } };

  expect(() => buildConfigText({ [row.key]: row.value }, [], deployment)).toThrowWithMessage(
    Error,
    `settings can't take ${row.key}: the deployment fixes ${row.key}, so leave it out`,
  );
});

test.each([
  '127.0.0.1',
  ' 127.2.3.4 ',
  '::1',
  '0:0:0:0:0:0:0:1',
  '::ffff:127.0.0.1',
  '',
  '   ',
  '\t',
])('it refuses listen %j when the probes cannot reach the pod', (listen) => {
  expect(() => buildConfigText({ listen }, [], {})).toThrowWithMessage(Error, /listen.*probes/u);
});

test.each(['0.0.0.0', '::', '192.0.2.7', '2001:db8::1'])(
  'it keeps a listen address the pod can use at %s',
  (listen) => {
    expect(YAML.parse(buildConfigText({ listen }, [], {}))).toStrictEqual({ listen });
  },
);

test('it refuses a secret file that redirects the installed store', () => {
  expect(() => buildConfigText({}, ['data_path'], {})).toThrowWithMessage(
    Error,
    "secretFiles can't take data_path: the deployment fixes data_path, so leave it out",
  );
});

test('it keeps settings that match the installation and backup job', () => {
  const settings = {
    port: 8080,
    data_path: '/data/nixie.db',
    root_key_path: '/run/secrets/nixie-root-key',
    backup_dir: '/data/backup',
    files_dir: '/data/files',
  };

  const text = buildConfigText(settings, [], { backup: { environment: {} } });

  expect(YAML.parse(text)).toStrictEqual(settings);
});

test.each([{}, { backup: { environment: {}, script: 'exit 0' } }])(
  'it keeps custom paths on an existing claim without the standard job %j',
  (deployment) => {
    const settings = {
      data_path: '/data/store.db',
      backup_dir: '/data/sets',
      files_dir: '/data/docs',
    };

    const text = buildConfigText(settings, [], { claimName: 'restored', ...deployment });

    expect(YAML.parse(text)).toStrictEqual(settings);
  },
);

test('it omits undefined settings and lets a secret file supply their value', () => {
  const text = buildConfigText(
    { owner_name: undefined, impd_token_path: undefined },
    ['impd_token_path'],
    {},
  );

  expect(text).toBe('"impd_token_path": "/run/secrets/impd-token"\n');
});

test('it refuses a top-level key in both settings and secretFiles without repeating its value', () => {
  const settings = { impd_token_path: '/custom/token' };

  expect(() => buildConfigText(settings, ['impd_token_path'], {})).toThrowWithMessage(
    Error,
    "secretFiles can't take impd_token_path: settings already has impd_token_path, so leave one of them out",
  );
});

test('it writes the path of a secret file into the entry that its key names', () => {
  const text = buildConfigText(
    {
      home_models: [
        { id: 'attic', model: 'moss-7b' },
        { id: 'cellar', model: 'fern-3b' },
        { id: 'shed', model: 'reed-1b' },
      ],
    },
    ['home_models.attic.key_path', 'impd_token_path', 'home_models.cellar.key_path'],
    {},
  );

  expect(YAML.parse(text)).toStrictEqual({
    home_models: [
      { id: 'attic', model: 'moss-7b', key_path: '/run/secrets/home-models.attic.key' },
      { id: 'cellar', model: 'fern-3b', key_path: '/run/secrets/home-models.cellar.key' },
      { id: 'shed', model: 'reed-1b' },
    ],
    impd_token_path: '/run/secrets/impd-token',
  });
});

test.each([
  { name: 'no such list', settings: {}, issue: 'settings has no list home_models' },
  { name: 'a mapping', settings: { home_models: {} }, issue: 'settings has no list home_models' },
  {
    name: 'one value in place of the list',
    settings: { home_models: 'misplaced' },
    issue: 'settings has no list home_models',
  },
  {
    name: 'a mistyped ID',
    settings: { home_models: [{ id: 'atic', model: 'moss-7b' }] },
    issue: 'home_models in settings has no entry with the ID attic',
  },
  {
    name: 'a list of texts',
    settings: { home_models: ['attic'] },
    issue: 'home_models in settings has no entry with the ID attic',
  },
  {
    name: 'an entry that has the field',
    settings: { home_models: [{ id: 'attic', key_path: 'misplaced' }] },
    issue: 'that entry in settings already has a key_path, so leave one of them out',
  },
])('it refuses the file of an entry for settings with $name, and repeats no setting', (row) => {
  expect(() =>
    buildConfigText(row.settings, ['home_models.attic.key_path'], {}),
  ).toThrowWithMessage(Error, `secretFiles can't take home_models.attic.key_path: ${row.issue}`);
});
