import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeDataBackup } from '../record/write-data-backup';
import { writeRecords } from '../record/write-records';
import { removeTestRecordKey } from '../test-utils/remove-test-record-key';
import { startTestLog } from '../test-utils/start-test-log';
import { localDataStorage } from '../writer/local-data-storage';
import { checkDatabaseCopies } from './check-database-copies';

async function setupTest() {
  const log = await startTestLog();
  const root = await mkdtemp(join(tmpdir(), 'nixie-copies-check-'));

  onTestFinished(() => rm(root, { recursive: true, force: true }));

  const directory = join(root, 'copies');

  const writeTexts = (texts: readonly string[]) =>
    writeRecords(
      log.log,
      texts.map((text) => ({
        kind: 'owner_message' as const,
        definitions: { snapshotHash: 'sha256:aa11' },
        erasable: { text },
      })),
    );

  const writeCopies = () =>
    writeDataBackup({
      storage: localDataStorage,
      dataDir: log.dataDir,
      directory,
      onCopied: () => {},
    });

  const check = (overrides: { readonly deploymentKey?: CryptoKey } = {}) =>
    checkDatabaseCopies({
      storage: localDataStorage,
      directory,
      deploymentKey: overrides.deploymentKey ?? log.log.deploymentKey,
      sampleSize: 10,
    });

  return { ...log, directory, writeTexts, writeCopies, check };
}

test('it passes copies whose sampled records decrypt under the deployment key', async () => {
  const ctx = await setupTest();

  await ctx.writeTexts(['first', 'second', 'third']);
  await ctx.writeCopies();

  const result = await ctx.check();

  expect(result).toStrictEqual({ status: 'passed', decrypted: 3 });
});

test('it passes copies that hold no sealed record', async () => {
  const ctx = await setupTest();

  await ctx.writeCopies();

  const result = await ctx.check();

  expect(result).toStrictEqual({ status: 'passed', decrypted: 0 });
});

test('it skips a record whose key was forgotten before the copy', async () => {
  const ctx = await setupTest();

  await ctx.writeTexts(['kept', 'forgotten']);

  await removeTestRecordKey(ctx.log, 2);

  await ctx.writeCopies();

  const result = await ctx.check();

  expect(result).toStrictEqual({ status: 'passed', decrypted: 1 });
});

test('it fails copies whose keys the deployment key cannot unwrap', async () => {
  const ctx = await setupTest();

  await ctx.writeTexts(['first', 'second']);
  await ctx.writeCopies();

  const otherKey = await crypto.subtle.generateKey({ name: 'AES-KW', length: 256 }, false, [
    'wrapKey',
    'unwrapKey',
  ]);

  const result = await ctx.check({ deploymentKey: otherKey });

  expect(result).toStrictEqual({
    status: 'failed',
    problems: [
      expect.stringMatching(/^the text of record [12] does not decrypt$/u),
      expect.stringMatching(/^the text of record [12] does not decrypt$/u),
    ],
  });
});

test('it fails copies whose key store holds none of the sampled keys', async () => {
  const ctx = await setupTest();

  await ctx.writeTexts(['first']);

  await removeTestRecordKey(ctx.log, 1);

  await ctx.writeCopies();

  const result = await ctx.check();

  expect(result).toStrictEqual({
    status: 'failed',
    problems: ['none of the 1 sampled records has its key in the copy'],
  });
});

test('it fails a copy that is not a database', async () => {
  const ctx = await setupTest();

  await ctx.writeTexts(['first']);
  await ctx.writeCopies();

  await writeFile(join(ctx.directory, 'nixie.db'), 'not a database, but long enough '.repeat(200));

  const result = await ctx.check();

  expect(result).toStrictEqual({
    status: 'failed',
    problems: [expect.stringContaining('nixie.db')],
  });
});

test('it fails a directory that lacks a database', async () => {
  const ctx = await setupTest();

  await ctx.writeCopies();

  await rm(join(ctx.directory, 'keys.db'));

  const result = await ctx.check();

  expect(result).toStrictEqual({ status: 'failed', problems: ['the copy has no keys.db'] });
});
