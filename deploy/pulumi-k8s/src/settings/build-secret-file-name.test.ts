import { expect, test } from 'bun:test';
import { buildSecretFileName } from './build-secret-file-name.ts';

test.each([
  ['impd_token_path', 'impd-token'],
  ['reader_tokens', 'reader-tokens'],
  ['home_models.attic.key_path', 'home-models.attic.key'],
])('it names the file of %s %s', (key, name) => {
  expect(buildSecretFileName(key)).toBe(name);
});
