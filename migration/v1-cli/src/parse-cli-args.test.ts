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
      {},
    ),
  ).toStrictEqual({
    kind: 'valid',
    ownerZone: null,
    rulesOut: null,
    options: {
      sourceDir: '/v1',
      keyFile: '/keys/deployment_key',
      fingerprintFile: '/v1.sha256',
      targetPath: '/v2/nixie.db',
      targetKeyFile: '/keys/root',
    },
  });
});

test('it reads the folder for the candidate rules file', () => {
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
        '--rules-out',
        '/v2/rules-from-v1',
      ],
      {},
    ),
  ).toMatchObject({ kind: 'valid', rulesOut: '/v2/rules-from-v1' });
});

test.each([
  [
    'an empty rules folder',
    [
      '--source=/v1',
      '--key-file=/k',
      '--fingerprint=/f',
      '--target=/t',
      '--target-key-file=/r',
      '--rules-out=',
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
  expect(parseCLIArgs(args, {})).toMatchObject({ kind: 'invalid' });
});

test('it never repeats a stray argument in its refusal', () => {
  expect(parseCLIArgs(['SYNTHETIC-KEY-TEXT'], {})).toStrictEqual({
    kind: 'invalid',
    issue: 'the arguments hold an unknown option or a stray value',
  });
});

test.each([
  ['an unset zone as none', {}, { kind: 'valid', ownerZone: null }],
  ['an empty zone as none', { NIXIE_OWNER_ZONE: '' }, { kind: 'valid', ownerZone: null }],
  [
    'the owner zone',
    { NIXIE_OWNER_ZONE: 'Australia/Sydney' },
    { kind: 'valid', ownerZone: 'Australia/Sydney' },
  ],
  [
    'a zone that is not one as a refusal',
    { NIXIE_OWNER_ZONE: 'Mars/Olympus' },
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
