import { expect, test } from 'bun:test';
import { buildVaultConfigLines } from './build-vault-config-lines';

test('it gives no line for a start with neither switch', () => {
  expect(buildVaultConfigLines({})).toStrictEqual([]);
});

test('it gives the vault lines for a start with the vault switch', () => {
  expect(buildVaultConfigLines({ NIXIE_VERIFY_VAULT: '1' })).toStrictEqual([
    'vault:',
    '  default_group: household',
  ]);
});

test('it gives the vault and the wallet lines for a start with the wallet switch', () => {
  expect(buildVaultConfigLines({ NIXIE_VERIFY_WALLET: '1' })).toStrictEqual([
    'vault:',
    '  default_group: household',
    'wallet: {}',
  ]);
});
