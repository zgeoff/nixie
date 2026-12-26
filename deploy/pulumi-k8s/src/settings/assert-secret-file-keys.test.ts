import { expect, test } from 'bun:test';
import { assertSecretFileKeys } from './assert-secret-file-keys.ts';

test('it takes keys of the file and fields of its entries', () => {
  expect(() => {
    assertSecretFileKeys([
      'impd_token_path',
      'home_models.attic.key_path',
      'home_models.cellar.key_path',
    ]);
  }).not.toThrow();
});

test.each([
  '',
  '_path',
  'home_models.attic',
  'home_models..key_path',
  'home_models.attic.key_path.more',
  'home_models.the attic.key_path',
  'home_models/attic',
])('it refuses the key %j, which names no setting', (key) => {
  expect(() => {
    assertSecretFileKeys([key]);
  }).toThrow(`secretFiles can't take ${key}: name a key of config.yaml`);
});

test.each([
  {
    keys: ['home_models.attic_1.key_path', 'home_models.attic-1.key_path'],
    issue:
      "secretFiles can't take home_models.attic-1.key_path: its file would replace the one of home_models.attic_1.key_path",
  },
  {
    keys: ['model_key', 'model_key_path'],
    issue: "secretFiles can't take model_key_path: its file would replace the one of model_key",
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
