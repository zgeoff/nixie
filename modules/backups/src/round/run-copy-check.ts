import type { WorkerContext } from '@heynixie/kernel';
import { toErrorFields } from '@heynixie/logger';
import { match } from 'ts-pattern';
import { BACKUP_SET_SUBJECT_TYPE, CHECK_EVERY_MS, CHECK_RETRY_MS } from '../constants.ts';
import type {
  BackupSource,
  BackupsScope,
  CheckOutcome,
  LastCheck,
  NumberedSet,
  OpenedCopy,
} from '../types.ts';
import { pickCheckStep } from './pick-check-step.ts';
import type { RoundDeps } from './types.ts';

interface PublishedFacts {
  readonly lastPublished: NumberedSet | null;
  readonly lastCheck: LastCheck | null;
}

// Asks the job for the newest pair when a check is due, and opens the pair once it is there.
export async function runCopyCheck(
  context: WorkerContext<BackupsScope>,
  deps: RoundDeps,
  facts: PublishedFacts,
): Promise<void> {
  const staging = deps.staging;

  const askedAtMs = await staging.readAskedFetch();

  const fetched = askedAtMs === null ? null : await staging.readFetched(askedAtMs);

  const step = pickCheckStep({
    nowMs: context.atMs,
    startedAtMs: deps.startedAtMs,
    checkEveryMs: CHECK_EVERY_MS,
    checkRetryMs: CHECK_RETRY_MS,
    hasPublished: facts.lastPublished !== null,
    lastCheck: facts.lastCheck,
    askedAtMs,
    fetched,
  });

  const record = async (outcome: CheckOutcome, reason: string | null): Promise<void> => {
    if (facts.lastPublished !== null) {
      const subject = { type: BACKUP_SET_SUBJECT_TYPE, id: facts.lastPublished.setID } as const;

      await context.write((tx) =>
        tx.append({ kind: 'backups.checked', subject, copies: [], payload: { outcome, reason } }),
      );
    }

    const level = outcome === 'opens' ? 'info' : 'warn';

    deps.memory.lastCheck = outcome;

    context.log('backups.checked', { outcome }, level);

    await staging.clearFetch();
  };

  await match(step)
    .with({ kind: 'wait' }, () => {})
    .with({ kind: 'ask' }, async () => {
      // An answer that came after nixie stopped waiting for it would hold a whole store.
      await staging.clearFetch();
      await staging.askForFetch(context.atMs);
    })
    .with({ kind: 'clear' }, () => staging.clearFetch())
    .with({ kind: 'record' }, (failed) => record(failed.outcome, failed.reason))
    .with({ kind: 'open' }, async (ready) => {
      const issue = await readPairIssue(context, deps, ready.pair);

      const outcome = issue === null ? 'opens' : 'broken';

      await record(outcome, issue);
    })
    .exhaustive();
}

interface FetchedPair {
  readonly folder: string;
  readonly fileNames: readonly string[];
}

// Why nixie could not come back whole from the pair, or null.
async function readPairIssue(
  context: WorkerContext<BackupsScope>,
  deps: RoundDeps,
  pair: FetchedPair,
): Promise<string | null> {
  const opened = await openPair(deps.openCopy, pair.folder);

  if (opened.kind === 'broken') {
    return opened.reason;
  }

  const listKeptFiles = deps.listKeptFiles;

  if (listKeptFiles === null) {
    return null;
  }

  const kept = await context.read((tx) =>
    listKeptFiles(tx.wired, { savedBeforeMs: opened.takenAtMs }),
  );

  const names = new Set(pair.fileNames);

  const missing = kept.filter((fileID) => !names.has(fileID)).length;

  return missing === 0
    ? null
    : `${String(missing)} of ${String(kept.length)} kept files are missing`;
}

// A pair that makes the check throw opens nothing either, and a retry each minute would copy a whole
// store each time.
async function openPair(openCopy: BackupSource['openCopy'], folder: string): Promise<OpenedCopy> {
  try {
    return await openCopy(folder);
  } catch (error) {
    return {
      kind: 'broken',
      reason: `the check of the copy stopped: ${toErrorFields(error).error}`,
    };
  }
}
