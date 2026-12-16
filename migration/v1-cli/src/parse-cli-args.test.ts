import { expect, test } from 'bun:test';
import { parseCLIArgs } from './parse-cli-args.ts';

test('it reads every option', () => {
  expect(
    parseCLIArgs([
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
    ]),
  ).toStrictEqual({
    kind: 'valid',
    options: {
      sourceDir: '/v1',
      keyFile: '/keys/deployment_key',
      fingerprintFile: '/v1.sha256',
      targetPath: '/v2/nixie.db',
      targetKeyFile: '/keys/root',
    },
  });
});

test.each([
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
  expect(parseCLIArgs(args)).toMatchObject({ kind: 'invalid' });
});

test('it never repeats a stray argument in its refusal', () => {
  expect(parseCLIArgs(['SYNTHETIC-KEY-TEXT'])).toStrictEqual({
    kind: 'invalid',
    issue: 'the arguments hold an unknown option or a stray value',
  });
});
