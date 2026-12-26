import { expect, test } from 'bun:test';
import { parseCLIArgs } from './parse-cli-args.ts';

test('it reads every option', () => {
  expect(
    parseCLIArgs(
      [
        '--source',
        '/v1',
        '--key-file',
        '/keys/deployment_key',
        '--fingerprint',
        '/v1.sha256',
        '--target',
        '/v2/nixie.db',
        '--target-key-file',
        '/keys/root',
      ],
      { NIXIE_FILES_DIR: '/v2/files' },
    ),
  ).toStrictEqual({
    kind: 'valid',
    settings: { sourceDir: '/v1', ownerZone: null, definitionsDir: null, v1ConfigFile: null },
    options: {
      sourceDir: '/v1',
      keyFile: '/keys/deployment_key',
      fingerprintFile: '/v1.sha256',
      targetPath: '/v2/nixie.db',
      targetKeyFile: '/keys/root',
      filesDir: '/v2/files',
    },
  });
});

test('it reads the definitions folder v1 last read from the environment', () => {
  expect(
    parseCLIArgs(
      [
        '--source',
        '/v1',
        '--key-file',
        '/k',
        '--fingerprint',
        '/v1.sha256',
        '--target',
        '/v2/nixie.db',
        '--target-key-file',
        '/r',
      ],
      { NIXIE_FILES_DIR: '/v2/files', NIXIE_DEFINITIONS_DIR: '/v1/definitions' },
    ),
  ).toMatchObject({ kind: 'valid', settings: { definitionsDir: '/v1/definitions' } });
});

test('it reads the config.yaml v1 last started with', () => {
  expect(
    parseCLIArgs(
      [
        '--source=/v1',
        '--key-file=/k',
        '--fingerprint=/f',
        '--target=/t',
        '--target-key-file=/r',
        '--v1-config=/v1/config.yaml',
      ],
      { NIXIE_FILES_DIR: '/v2/files' },
    ),
  ).toMatchObject({ kind: 'valid', settings: { v1ConfigFile: '/v1/config.yaml' } });
});

test.each([
  [
    'an empty v1 config path',
    [
      '--source=/v1',
      '--key-file=/k',
      '--fingerprint=/f',
      '--target=/t',
      '--target-key-file=/r',
      '--v1-config=',
    ],
  ],
  [
    'the removed rules folder option',
    [
      '--source=/v1',
      '--key-file=/k',
      '--fingerprint=/f',
      '--target=/t',
      '--target-key-file=/r',
      '--rules-out=/v2/rules-from-v1',
    ],
  ],
  [
    'a missing fingerprint',
    ['--source', '/v1', '--key-file', '/k', '--target', '/v2/nixie.db', '--target-key-file', '/r'],
  ],
  ['an unknown option', ['--source', '/v1', '--force']],
  ['a positional argument', ['/v1']],
  [
    'empty values',
    ['--source=', '--key-file=', '--fingerprint=', '--target=', '--target-key-file='],
  ],
])('it refuses %s', (_case, args) => {
  expect(parseCLIArgs(args, { NIXIE_FILES_DIR: '/v2/files' })).toMatchObject({ kind: 'invalid' });
});

test('it never repeats a stray argument in its refusal', () => {
  expect(parseCLIArgs(['SYNTHETIC-KEY-TEXT'], {})).toStrictEqual({
    kind: 'invalid',
    issue: 'the arguments hold an unknown option or a stray value',
  });
});

test.each([
  [
    'an unset zone as none',
    { NIXIE_FILES_DIR: '/v2/files' },
    { kind: 'valid', settings: { ownerZone: null } },
  ],
  [
    'an empty zone as none',
    { NIXIE_FILES_DIR: '/v2/files', NIXIE_OWNER_ZONE: '' },
    { kind: 'valid', settings: { ownerZone: null } },
  ],
  [
    'the owner zone',
    { NIXIE_FILES_DIR: '/v2/files', NIXIE_OWNER_ZONE: 'Australia/Sydney' },
    { kind: 'valid', settings: { ownerZone: 'Australia/Sydney' } },
  ],
  [
    'an unset files folder as a refusal',
    {},
    {
      kind: 'invalid',
      issue: 'NIXIE_FILES_DIR must name the folder that nixie start will keep files in',
    },
  ],
  [
    'an empty files folder as a refusal',
    { NIXIE_FILES_DIR: '' },
    {
      kind: 'invalid',
      issue: 'NIXIE_FILES_DIR must name the folder that nixie start will keep files in',
    },
  ],
  [
    'a zone that is not one as a refusal',
    { NIXIE_FILES_DIR: '/v2/files', NIXIE_OWNER_ZONE: 'Mars/Olympus' },
    {
      kind: 'invalid',
      issue: 'NIXIE_OWNER_ZONE must be an IANA time zone, such as Australia/Sydney',
    },
  ],
])('it reads %s', (_case, env, parsed) => {
  const args = [
    '--source',
    '/v1',
    '--key-file',
    '/k',
    '--fingerprint',
    '/f',
    '--target',
    '/v2/nixie.db',
    '--target-key-file',
    '/r',
  ];

  expect(parseCLIArgs(args, env)).toMatchObject(parsed);
});
