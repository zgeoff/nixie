import { expect, test } from 'bun:test';
import { parseSecretFileKey } from './parse-secret-file-key.ts';

test('it reads the list, the ID and the field of an entry', () => {
  expect(parseSecretFileKey('home_models.attic.key_path')).toStrictEqual({
    list: 'home_models',
    id: 'attic',
    field: 'key_path',
  });
});

test('it returns null for a key of the file itself', () => {
  expect(parseSecretFileKey('impd_token_path')).toBeNull();
});
