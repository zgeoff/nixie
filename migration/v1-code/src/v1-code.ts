import { RUN_SHORT_ID_PREFIX, buildCodeImportEvents } from '@heynixie/code/import';
import type { EventLog } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import { readImportedFile } from '@heynixie/files/import';
import { mintImportShortIDs } from '@heynixie/kernel/import';
import type { ReadTransaction } from '@heynixie/storage';
import type {
  FeatureImporter,
  ImportReport,
  Mismatch,
  StagedStore,
  Unseen,
  V1Source,
} from '@heynixie/v1-import/extension';
import invariant from 'tiny-invariant';
import { collectCodePlan } from './collect-code-plan.ts';
import { collectCodeRefusals } from './collect-code-refusals.ts';
import { readV1CodeSource } from './read-v1-code-source.ts';
import { readStagedFiles } from './staged/read-staged-files.ts';
import { readStagedFinishes } from './staged/read-staged-finishes.ts';
import { readStagedInputs } from './staged/read-staged-inputs.ts';
import { readStagedSends } from './staged/read-staged-sends.ts';
import type { CodePlan } from './types.ts';

// Copies each v1 code file into the files service under the ID the model saw, and opens each file v1
// showed in a thread to that thread, sending nothing. Forgetting a copy erases the v1 records it
// came from; forgetting the history leaves the copy.
export function v1Code(): FeatureImporter {
  return {
    name: 'code',
    tables: ['code_files', 'code_file_sends'],
    check: (source) => Promise.resolve(readRefusals(source)),
    run: (source, target) => runCodeImport(source, target),
    verify: (source, target) => readMismatches(source, target),
  };
}

function readRefusals(source: V1Source) {
  try {
    return collectCodeRefusals(readV1CodeSource(source));
  } catch (error) {
    return [
      {
        code: 'source-damaged',
        detail: `the v1 code tables can't be read: ${error instanceof Error ? error.message : String(error)}. Restore the v1 data from a backup taken by v1, and import again.`,
      },
    ];
  }
}

async function runCodeImport(source: V1Source, target: StagedStore): Promise<ImportReport> {
  const data = readV1CodeSource(source);

  const staged = await target.read(async (tx, log) => ({
    files: await readStagedFiles(tx, log, data.files, target.eventIDOf),
    inputs: await readStagedInputs(tx, log, data, target.eventIDOf),
    finishes: await readStagedFinishes(tx, log, data.resultsWithoutFiles, target.eventIDOf),
    sends: await readStagedSends(tx, log, data.sends, target.eventIDOf),
  }));

  // The plan decides which runs the import keeps, so it draws a short ID for each kept run only.
  const drawn = await target.read(async (tx, log) => {
    const inputs = {
      source: data,
      staged: staged.files,
      stagedInputs: staged.inputs,
      stagedFinishes: staged.finishes,
      sendRecords: staged.sends,
      assistantID: target.actors.assistantID,
      eventIDOf: target.eventIDOf,
      newID: () => crypto.randomUUID(),
    };

    const drafted = collectCodePlan({ ...inputs, newRunShortID: () => RUN_SHORT_ID_PREFIX });

    const newRunShortID = await mintImportShortIDs(tx, log, {
      prefix: RUN_SHORT_ID_PREFIX,
      count: drafted.plan.runs.length,
      ids: { bytes: (count) => crypto.getRandomValues(new Uint8Array(count)) },
    });

    const planned = collectCodePlan({ ...inputs, newRunShortID });

    return { planned, already: await countImported(tx, log, planned) };
  });

  const planned = drawn.planned;
  const already = drawn.already;

  if (already > 0 && already !== planned.counts.files) {
    throw new Error(
      `the staged store holds ${String(already)} of ${String(planned.counts.files)} v1 code files; start the import again on a fresh store`,
    );
  }

  const result =
    already > 0
      ? ({ kind: 'imported', imported: 0, skipped: already } as const)
      : await writePlan(target, planned.plan);

  if (result.kind !== 'imported') {
    throw new Error(
      `the event log refused an imported code event (${result.reason}): ${result.detail}`,
    );
  }

  return {
    counts: {
      ...planned.counts,
      alreadyImported: result.skipped,
      ...Object.fromEntries(
        [...planned.filesByTask].map(([taskID, files]) => [`filesInTask:${taskID}`, files]),
      ),
    },
    accounted: planned.accounted,
    excluded: planned.excluded,
    unseen: collectUnseen(planned.counts.runsWithoutInputs),
  };
}

async function countImported(
  tx: ReadTransaction,
  log: EventLog,
  planned: CodePlan,
): Promise<number> {
  let count = 0;

  for (const run of planned.plan.runs) {
    for (const file of run.files) {
      const subject = await log.resolveShortID(tx, file.shortID);

      count += subject?.type === FILE_SUBJECT_TYPE ? 1 : 0;
    }
  }

  return count;
}

// Writes the bytes of each file, and then the events that name them.
async function writePlan(target: StagedStore, plan: CodePlan['plan']) {
  const events = buildCodeImportEvents(plan, () => crypto.randomUUID());

  for (const content of events.contents) {
    await target.files.write(content.fileID, content.sealed);
  }

  return target.write((tx, log) => importEvents(tx, log, events.records));
}

// What a forget of a file doesn't reach, because nothing links the code run to what it read.
function collectUnseen(runs: number): readonly Unseen[] {
  return runs === 0
    ? []
    : [
        {
          what: `${String(runs)} ${runs === 1 ? 'code run' : 'code runs'} from v1 with no record of what ${runs === 1 ? 'it' : 'they'} read`,
          detail:
            'When you forget a file that one of them read, what the code run printed stays until you forget that code run too.',
        },
      ];
}

// Holds the store to what the import plans for each v1 file: a copy left out is absent, and a copy
// holds the history attachment's bytes, open to the thread v1 kept the file in and to each thread
// a send the plan keeps showed it in.
async function readMismatches(source: V1Source, target: StagedStore): Promise<readonly Mismatch[]> {
  const data = readV1CodeSource(source);

  const staged = await target.read(async (tx, log) => ({
    files: await readStagedFiles(tx, log, data.files, target.eventIDOf),
    sends: await readStagedSends(tx, log, data.sends, target.eventIDOf),
  }));

  // The check reads only each file's outcome, so the runs it plans need no inputs and no drawn
  // short ID.
  const planned = collectCodePlan({
    source: data,
    staged: staged.files,
    stagedInputs: new Map(),
    stagedFinishes: new Set(),
    sendRecords: staged.sends,
    assistantID: target.actors.assistantID,
    eventIDOf: target.eventIDOf,
    newID: () => crypto.randomUUID(),
    newRunShortID: () => RUN_SHORT_ID_PREFIX,
  });

  const mismatches: Mismatch[] = [];

  for (const file of data.files) {
    const outcome = planned.outcomes.get(file.fileID);
    const want = staged.files.get(file.fileID);

    invariant(outcome !== undefined && want !== undefined, `the plan missed ${file.fileID}`);

    const subject = await target.read((tx, log) => log.resolveShortID(tx, file.fileID));

    if (outcome.kind === 'left-out') {
      if (subject !== null) {
        mismatches.push({
          what: `code file ${file.fileID}`,
          detail: `it was imported, though the import leaves it out: ${outcome.reason}`,
        });
      }

      continue;
    }

    invariant(want.kind === 'present', `the plan copies ${file.fileID} only from its history`);

    const copy =
      subject?.type === FILE_SUBJECT_TYPE ? await readImportedFile(target, subject.id) : null;

    if (copy === null) {
      mismatches.push({ what: `code file ${file.fileID}`, detail: 'it was not imported' });
      continue;
    }

    if (copy.bytes === null || !Buffer.from(copy.bytes).equals(Buffer.from(want.content))) {
      mismatches.push({
        what: `code file ${file.fileID}`,
        detail: 'its copy differs from the history attachment',
      });
    }

    const wantThreads = [...new Set([outcome.scope, ...outcome.sendScopes])].toSorted();

    if (copy.threadIDs.join('\n') !== wantThreads.join('\n')) {
      mismatches.push({
        what: `code file ${file.fileID}`,
        detail: `v1 kept or sent it in ${listThreads(wantThreads)}, and the copy opens to ${listThreads(copy.threadIDs)}`,
      });
    }
  }

  return mismatches;
}

function listThreads(threadIDs: readonly string[]): string {
  return threadIDs.length === 0 ? 'no thread' : threadIDs.join(', ');
}
