import { expect, test } from 'bun:test';
import { readTestRecordKeyRows } from '@heynixie/log/test-utils';
import { sql } from 'kysely';
import { startTestVault } from '../test-utils';
import { writeEntryAdd } from './write-entry-add';

async function setupTest() {
  const api = await startTestVault();

  const request = {
    label: 'forum login of the garden club',
    origins: ['https://forum.example.org'],
    username: null,
    password: 'plain-password-12',
    group: undefined,
    isAssistantOwned: false,
    guard: () => Promise.resolve(true),
  };

  return {
    api,
    request,
    context: api.vault.context,
    countKeys: async () => {
      const rows = await readTestRecordKeyRows(api.writer);

      return rows.length;
    },
    countMarks: async () => {
      const result = await sql`select count(*) as marks from vault_key_marks`.execute(
        api.writer.db,
      );

      return result.rows;
    },
  };
}

test('it removes the keys it made when the write throws, and leaves no mark', async () => {
  const ctx = await setupTest();

  const added = writeEntryAdd(ctx.context, {
    ...ctx.request,
    guard: () => Promise.reject(new Error('the check failed')),
  });

  await Promise.allSettled([added]);

  expect(added).rejects.toThrow('the check failed');

  const keys = await ctx.countKeys();
  const marks = await ctx.countMarks();

  expect({ keys, marks }).toStrictEqual({
    keys: 0,
    marks: [{ marks: 0 }],
  });
});

test('it removes the keys it made when the guard refuses', async () => {
  const ctx = await setupTest();

  const result = await writeEntryAdd(ctx.context, {
    ...ctx.request,
    guard: () => Promise.resolve(false),
  });

  const keys = await ctx.countKeys();

  expect({ result, keys }).toStrictEqual({
    result: { kind: 'refused' },
    keys: 0,
  });
});

test('it gives a second entry another account when the first short ID is taken', async () => {
  const ctx = await setupTest();

  const shortIDs = ['takenaccount', 'takenaccount', 'freeaccount'];

  const context = {
    ...ctx.context,
    createShortID: () => shortIDs.shift() ?? 'unexpected',
  };

  const first = await writeEntryAdd(context, ctx.request);
  const second = await writeEntryAdd(context, ctx.request);

  expect({ first, second }).toStrictEqual({
    first: { kind: 'added', account: 'takenaccount' },
    second: { kind: 'added', account: 'freeaccount' },
  });
});
