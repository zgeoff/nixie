import { expect, test } from 'bun:test';
import { buildSecretFileName } from './build-secret-file-name.ts';

test.each([
  ['impd_token_path', 'impd-token'],
  ['reader_tokens', 'reader-tokens'],
  ['captcha_solver_key_path', 'captcha-solver-key'],
])('it names the file of %s %s', (key, name) => {
  expect(buildSecretFileName(key)).toBe(name);
});
