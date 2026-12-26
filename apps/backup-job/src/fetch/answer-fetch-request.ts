import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import {
  FETCH_FILES,
  SHARED_FILES,
  parseFetchAnswer,
  parseFetchRequest,
} from '@heynixie/backup-set';
import type { FetchAnswer } from '@heynixie/backup-set';
import { readOptionalText, toSettledResult } from '@zgeoff/std';
import { RepositoryError } from '../types.ts';
import type { Repositories } from '../types.ts';
import { writeTextWhole } from '../utils/write-text-whole.ts';
import { copyPair } from './copy-pair.ts';

// Fetches the newest pair back when nixie asks for it, and resolves to the answer it left, or to null
// when nixie waits for none.
export async function answerFetchRequest(
  repositories: Repositories,
  backupDir: string,
): Promise<FetchAnswer | null> {
  const askedAtMs = await readOpenRequest(backupDir);

  if (askedAtMs === null) {
    return null;
  }

  const fetchedFolder = join(backupDir, SHARED_FILES.fetched);

  await rm(fetchedFolder, { recursive: true, force: true });

  const answer = await readAnswer(repositories, join(fetchedFolder, FETCH_FILES.pair), askedAtMs);

  // nixie takes a request back after a day, and nothing would then remove the pair.
  const stillAskedAtMs = await readAskedAt(backupDir);

  if (stillAskedAtMs !== askedAtMs) {
    await rm(fetchedFolder, { recursive: true, force: true });

    return null;
  }

  await mkdir(fetchedFolder, { recursive: true, mode: 0o700 });
  await writeTextWhole(join(fetchedFolder, FETCH_FILES.answer), JSON.stringify(answer));

  return answer;
}

// When nixie asked, or null when it asked for nothing that is still to answer.
async function readOpenRequest(backupDir: string): Promise<number | null> {
  const askedAtMs = await readAskedAt(backupDir);
  const text = await readOptionalText(join(backupDir, SHARED_FILES.fetched, FETCH_FILES.answer));

  const answer = text === undefined ? null : parseFetchAnswer(text);

  return answer?.askedAtMs === askedAtMs ? null : askedAtMs;
}

async function readAskedAt(backupDir: string): Promise<number | null> {
  const text = await readOptionalText(
    join(backupDir, SHARED_FILES.fetchRequest, FETCH_FILES.request),
  );

  return text === undefined ? null : parseFetchRequest(text);
}

async function readAnswer(
  repositories: Repositories,
  folder: string,
  askedAtMs: number,
): Promise<FetchAnswer> {
  const fetched = await toSettledResult(
    copyPair(repositories, { folder, dataSnapshotID: null, files: 'names' }),
  );

  if (fetched.status === 'rejected') {
    if (fetched.reason instanceof RepositoryError) {
      return { format: 1, askedAtMs, outcome: 'failed', failure: fetched.reason.message };
    }

    throw fetched.reason;
  }

  return fetched.value.kind === 'fetched'
    ? { format: 1, askedAtMs, outcome: 'fetched', fileNames: fetched.value.fileNames }
    : { format: 1, askedAtMs, outcome: 'failed', failure: fetched.value.detail };
}
