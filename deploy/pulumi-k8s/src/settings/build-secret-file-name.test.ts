import { expect, test } from 'bun:test';
import { buildSecretFileName } from './build-secret-file-name.ts';

test.each([
  ['impd_token_path', 'impd-token'],
  ['reader_tokens', 'reader-tokens'],
])('it names the file of %s %s', (key, name) => {
  expect(buildSecretFileName(key)).toBe(name);
});
