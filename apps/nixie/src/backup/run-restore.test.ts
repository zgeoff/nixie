import { expect, test } from 'bun:test';
import type { RestoredBackup } from '@heynixie/store-sqlite';
import { runRestore } from './run-restore.ts';

function setupTest() {
  const lines: string[] = [];

  return {
    lines,
    restore: (restored: RestoredBackup) =>
      runRestore({
        from: '/backups/saved',
        dataPath: '/data/nixie.db',
        filesDir: null,
        backupDir: null,
        rootKeyPath: null,
        isConfirmed: true,
        print: (line) => {
          lines.push(line);
        },
        log: () => {},
        clock: { now: () => 5000, sleep: () => Promise.resolve() },
        ids: { uuid: () => 'an-id', bytes: (count) => new Uint8Array(count) },
        restore: () => Promise.resolve(restored),
      }),
  };
}

test.each([
  {
    name: 'a restored store that starts held',
    restored: { kind: 'restored', isHeld: true },
    code: 0,
    line: 'restored /data/nixie.db from /backups/saved; nixie starts held, and runs its work again once you resume it',
  },
  {
    name: 'a failed upgrade put back',
    restored: { kind: 'restored', isHeld: false },
    code: 0,
    line: 'restored /data/nixie.db from /backups/saved; the store is as it was before the upgrade, with no new hold',
  },
  {
    name: 'a restore that is not confirmed',
    restored: { kind: 'refused', reason: 'unconfirmed', detail: 'to restore, add --yes' },
    code: 2,
    line: 'refused unconfirmed: to restore, add --yes',
  },
  {
    name: 'a refusal',
    restored: { kind: 'refused', reason: 'no-keys', detail: 'no keys there' },
    code: 1,
    line: 'refused no-keys: no keys there',
  },
] as const)('it prints how $name ended, with exit code $code', async (row) => {
  const ctx = setupTest();

  const code = await ctx.restore(row.restored);

  expect({ code, lines: ctx.lines }).toStrictEqual({ code: row.code, lines: [row.line] });
});
