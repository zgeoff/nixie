import { expect, test } from 'bun:test';
import { assertSecretFileKeys } from './assert-secret-file-keys.ts';

test('it takes keys of the file', () => {
  expect(() => {
    assertSecretFileKeys(['impd_token_path', 'captcha_solver_key_path', 'reader_tokens']);
  }).not.toThrow();
});

test.each([
  '',
  '_path',
  'greenhouse.token_path',
  'greenhouse.attic.token_path',
  'greenhouse token_path',
  'greenhouse/token_path',
])('it refuses the key %j, which names no setting', (key) => {
  expect(() => {
    assertSecretFileKeys([key]);
  }).toThrowWithMessage(
    Error,
    `secretFiles can't take ${key}: name a key of config.yaml, such as impd_token_path`,
  );
});

test.each([
  {
    keys: ['impd_token_path', 'impd-token_path'],
    issue:
      "secretFiles can't take impd-token_path: its file would replace the one of impd_token_path",
  },
  {
    keys: ['impd_token', 'impd_token_path'],
    issue: "secretFiles can't take impd_token_path: its file would replace the one of impd_token",
  },
  {
    keys: ['nixie_root_key_path'],
    issue: "secretFiles can't take nixie_root_key_path: its file would replace the one of rootKey",
  },
])('it refuses the last of $keys, whose file has the name of another', (row) => {
  expect(() => {
    assertSecretFileKeys(row.keys);
  }).toThrow(row.issue);
});
