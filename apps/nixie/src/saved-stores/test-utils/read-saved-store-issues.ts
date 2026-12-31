import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { zstdDecompressSync } from 'node:zlib';
import { createFakeCodeRuntime, runFakeLines } from '@heynixie/code/test-utils';
import { createStandInService } from '@heynixie/coding/test-utils';
import { manualClock } from '@heynixie/kernel/test-utils';
import { createLog } from '@heynixie/logger';
import { createFastmailMailbox } from '@heynixie/mailhost-fastmail/test-utils';
import { createGrokStandIn } from '@heynixie/speech-xai/test-utils';
import { z } from 'zod';
import { JSON_VALUE, SAVED_FILES, STORY_MARK } from './constants.ts';
import { findAnswerIssue } from './find-answer-issue.ts';
import { startStoredNixie } from './start-stored-nixie.ts';
import type { StoredNixie } from './start-stored-nixie.ts';
import type { ChangeFeatures, SavedReads } from './types.ts';

const savedRead = z.strictObject({ operation: z.string(), input: JSON_VALUE, output: JSON_VALUE });

const savedReads: z.ZodType<SavedReads> = z.strictObject({
  atMs: z.int(),
  origin: z.string().optional(),
  reads: z.array(savedRead),
});

// Opens a copy of a saved store with today's code, rebuilds every projection, and acts each saved
// read. Returns what went wrong, or nothing when the store still opens, answers as it did and logs no
// text of the story.
export async function readSavedStoreIssues(
  folder: string,
  changeFeatures?: ChangeFeatures,
): Promise<readonly string[]> {
  const copy = await mkdtemp(join(tmpdir(), 'nixie-saved-store-'));

  const logIssues: string[] = [];

  try {
    const install = await readFile(join(dirname(folder), SAVED_FILES.install));
    const packed = await readFile(join(folder, SAVED_FILES.store));
    const text = await readFile(join(folder, SAVED_FILES.reads), 'utf8');

    const saved = savedReads.parse(JSON.parse(text));
    const dataPath = join(copy, 'nixie.db');

    await writeFile(
      dataPath,
      zstdDecompressSync(packed, { dictionary: zstdDecompressSync(install) }),
      { mode: 0o600 },
    );

    const clock = manualClock(saved.atMs);

    const writeLine = createLog({
      write: (line) => {
        if (line.includes(STORY_MARK)) {
          logIssues.push(`the log holds a text of the story: ${line.trim()}`);
        }
      },
      clock,
      level: 'debug',
    });

    const nixie = await startStoredNixie({
      speech: createGrokStandIn(),
      dataPath,
      clock,
      purpose: 'check',
      runtime: createFakeCodeRuntime(runFakeLines).runtime,
      codingService: createStandInService().service,
      mailbox: createFastmailMailbox(clock.now),
      ...(saved.origin === undefined ? {} : { origin: saved.origin }),
      log: (event, fields, level) => {
        writeLine(event, fields, level);

        if (event === 'store.commit_hook_failed') {
          logIssues.push(`a commit hook threw: ${JSON.stringify(fields)}`);
        }
      },
      ...(changeFeatures === undefined ? {} : { changeFeatures }),
    });

    if (nixie.kind === 'refused') {
      return [`refused ${nixie.reason}: ${nixie.detail}`, ...logIssues];
    }

    let issues: readonly string[] = [];

    try {
      issues = await readAnswerIssues(nixie, saved);
    } finally {
      await nixie.stop();
    }

    return [...logIssues, ...issues];
  } finally {
    await rm(copy, { recursive: true, force: true });
  }
}

const failingWorker = z.object({ worker: z.string(), reason: z.string() });
const status = z.object({ failing: z.array(failingWorker) });

async function readAnswerIssues(
  nixie: Extract<StoredNixie, { kind: 'started' }>,
  saved: SavedReads,
): Promise<readonly string[]> {
  const issues: string[] = [];

  for (const read of saved.reads) {
    const answer = await nixie.act(read.operation, read.input);

    const issue = findAnswerIssue(read.output, answer, 'the answer');

    if (issue !== null) {
      issues.push(`${read.operation} ${JSON.stringify(read.input)}: ${issue}`);
    }
  }

  const answer = await nixie.act('kernel.status', {});

  const failing = status.parse(answer).failing;

  return [...issues, ...failing.map((worker) => `${worker.worker} is failing: ${worker.reason}`)];
}
