import { expect, test } from 'bun:test';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseFetchAnswer } from '@heynixie/backup-set';
import { createTempDir } from '@zgeoff/testing/fs';
import { runPublish } from '../run-publish.ts';
import { createTestRepository } from '../test-utils/create-test-repository.ts';
import { writeStagedSet } from '../test-utils/write-staged-set.ts';
import { answerFetchRequest } from './answer-fetch-request.ts';

async function setupTest() {
  const folder = createTempDir('nixie-backup-job').path;
  const backupDir = join(folder, 'backup');
  const filesDir = join(folder, 'files');

  mkdirSync(backupDir);
  mkdirSync(filesDir);
  writeFileSync(join(filesDir, 'kettle'), 'sealed kettle');

  const repositories = { data: createTestRepository('data'), keys: createTestRepository('keys') };

  writeStagedSet(backupDir, { set: 1, logSeq: 100 });

  await runPublish(repositories, {
    backupDir,
    filesDir,
    retention: { hourly: 24, daily: 7, weekly: 4, monthly: 6 },
  });

  const answered = join(backupDir, 'restore-check-fetch');

  return {
    ...repositories,
    answered,
    answer: () => answerFetchRequest(repositories, backupDir),
    ask: (atMs: number) => {
      mkdirSync(join(backupDir, 'restore-check'), { recursive: true });

      writeFileSync(
        join(backupDir, 'restore-check', 'request.json'),
        JSON.stringify({ format: 1, askedAtMs: atMs }),
      );
    },
    takeBack: () => {
      rmSync(join(backupDir, 'restore-check'), { recursive: true });
    },
    readAnswer: () => parseFetchAnswer(readFileSync(join(answered, 'answer.json'), 'utf8')),
  };
}

test('it fetches the two databases, with only the names of the files', async () => {
  const ctx = await setupTest();

  ctx.ask(5000);

  await ctx.answer();

  expect({ answer: ctx.readAnswer(), pair: readdirSync(join(ctx.answered, 'pair')) }).toStrictEqual(
    {
      answer: { format: 1, askedAtMs: 5000, outcome: 'fetched', fileNames: ['kettle'] },
      pair: expect.toIncludeSameMembers(['keys.db', 'nixie.db']),
    },
  );
});

test('it answers each request once', async () => {
  const ctx = await setupTest();

  ctx.ask(5000);

  await ctx.answer();

  const again = await ctx.answer();

  ctx.ask(6000);

  const next = await ctx.answer();

  expect({ again, next }).toMatchObject({ again: null, next: { askedAtMs: 6000 } });
});

test('it says why the fetch failed', async () => {
  const ctx = await setupTest();

  ctx.ask(5000);

  await ctx.keys.removeSnapshots(['keys-1']);
  await ctx.answer();

  expect(ctx.readAnswer()).toStrictEqual({
    format: 1,
    askedAtMs: 5000,
    outcome: 'failed',
    failure: 'the key repository holds no keys',
  });
});

test('it leaves nothing behind when nixie takes the request back meanwhile', async () => {
  const ctx = await setupTest();

  ctx.ask(5000);

  ctx.data.setHook((call) => {
    if (call === 'restore') {
      ctx.takeBack();
    }
  });

  const answer = await ctx.answer();

  expect({ answer, isThere: existsSync(ctx.answered) }).toStrictEqual({
    answer: null,
    isThere: false,
  });
});
