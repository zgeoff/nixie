import { expect, test } from 'bun:test';
import { readTestRecordKeyRows } from '@heynixie/log/test-utils';
import { startTestVault } from '../test-utils';
import { readSealedValue } from './read-sealed-value';
import { sweepVaultKeys } from './sweep-vault-keys';
import { writeSealedValue } from './write-sealed-value';

async function setupTest() {
  const api = await startTestVault();

  return { api, context: api.vault.context };
}

test('it reads back a value that starts with a byte-order mark whole', async () => {
  const ctx = await setupTest();

  const value = '﻿passw0rd-with-a-mark';

  const keyID = await writeSealedValue(ctx.context, 'secret', value);
  const read = await readSealedValue(ctx.context.log, keyID, 'secret');

  expect(read).toBe(value);
});

test('it reads null for a value opened as another column', async () => {
  const ctx = await setupTest();
  const keyID = await writeSealedValue(ctx.context, 'secret', 'plain-password-12');
  const read = await readSealedValue(ctx.context.log, keyID, 'label');

  expect(read).toBeNull();
});

test('it keeps the value out of the key store rows in the clear', async () => {
  const ctx = await setupTest();

  await writeSealedValue(ctx.context, 'secret', 'plain-password-12');

  const rows = await readTestRecordKeyRows(ctx.api.writer);

  const text = rows.map((row) => new TextDecoder('latin1').decode(row.wrapped)).join('');

  expect(text).not.toInclude('plain-password-12');
});

test('it removes a key that was marked and that no entry names, at the start sweep', async () => {
  const ctx = await setupTest();
  const keyID = await writeSealedValue(ctx.context, 'secret', 'plain-password-12');
  const swept = await sweepVaultKeys(ctx.context);
  const value = await readSealedValue(ctx.context.log, keyID, 'secret');

  expect({ swept, value }).toStrictEqual({ swept: [keyID], value: null });
});
