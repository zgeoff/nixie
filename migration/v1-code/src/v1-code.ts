import { CODE_KINDS, FILE_SUBJECT_TYPE, buildCodeImportEvents } from '@heynixie/code/import';
import type { EventLog } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import type { ReadTransaction } from '@heynixie/storage';
import type {
  FeatureImporter,
  ImportReport,
  Mismatch,
  StagedStore,
  V1Source,
} from '@heynixie/v1-import/extension';
import invariant from 'tiny-invariant';
import { collectCodePlan } from './collect-code-plan.ts';
import { collectCodeRefusals } from './collect-code-refusals.ts';
import { readV1CodeSource } from './read-v1-code-source.ts';
import { readStagedFiles } from './staged/read-staged-files.ts';
import { readStagedSends } from './staged/read-staged-sends.ts';
import type { CodePlan } from './types.ts';

// Copies each file a v1 tool run wrote out of the imported history into the code feature, under the
// ID the model already saw, and marks each file v1 showed in a thread as sent, sending nothing.
// Forgetting a copy erases the v1 records it came from; forgetting the history leaves the copy.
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

const RUN_SHORT_ID_ATTEMPTS = 5;

async function runCodeImport(source: V1Source, target: StagedStore): Promise<ImportReport> {
  const data = readV1CodeSource(source);

  const staged = await target.read(async (tx, log) => ({
    files: await readStagedFiles(tx, log, data.files, target.eventIDOf),
    sends: await readStagedSends(tx, log, data.sends, target.eventIDOf),
  }));

  for (let attempt = 1; ; attempt += 1) {
    const planned = collectCodePlan({
      source: data,
      staged: staged.files,
      sendRecords: staged.sends,
      assistantID: target.actors.assistantID,
      eventIDOf: target.eventIDOf,
      newID: () => crypto.randomUUID(),
      newRunShortID: buildRunShortID,
    });

    const written = await target.write(async (tx, log) => {
      const already = await countImported(tx, log, planned);

      if (already === planned.counts.files && already > 0) {
        return { kind: 'imported', imported: 0, skipped: already } as const;
      }

      if (already > 0) {
        throw new Error(
          `the staged store holds ${String(already)} of ${String(planned.counts.files)} v1 code files; start the import again on a fresh store`,
        );
      }

      return importEvents(
        tx,
        log,
        buildCodeImportEvents(planned.plan, () => crypto.randomUUID()),
      );
    });

    if (written.kind === 'imported') {
      return {
        counts: {
          ...planned.counts,
          alreadyImported: written.skipped,
          ...Object.fromEntries(
            [...planned.filesByTask].map(([taskID, files]) => [`filesInTask:${taskID}`, files]),
          ),
        },
        accounted: planned.accounted,
        excluded: planned.excluded,
      };
    }

    if (written.reason !== 'conflict' || attempt === RUN_SHORT_ID_ATTEMPTS) {
      throw new Error(
        `the event log refused an imported code event (${written.reason}): ${written.detail}`,
      );
    }
  }
}

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

// A code run's short ID in the kernel's form: its prefix, then four base-36 characters.
function buildRunShortID(): string {
  return `c${[...crypto.getRandomValues(new Uint8Array(4))].map((byte) => ALPHABET.charAt(byte % 36)).join('')}`;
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

// Holds the store to what the import plans for each v1 file: a copy left out is absent, and a copy
// holds the history attachment's bytes, in the scope v1 kept the file in, with one send mark for
// each v1 send the plan keeps, in that send's scope.
function readMismatches(source: V1Source, target: StagedStore): Promise<readonly Mismatch[]> {
  const data = readV1CodeSource(source);

  return target.read(async (tx, log) => {
    const files = await readStagedFiles(tx, log, data.files, target.eventIDOf);
    const sends = await readStagedSends(tx, log, data.sends, target.eventIDOf);

    const planned = collectCodePlan({
      source: data,
      staged: files,
      sendRecords: sends,
      assistantID: target.actors.assistantID,
      eventIDOf: target.eventIDOf,
      newID: () => crypto.randomUUID(),
      newRunShortID: buildRunShortID,
    });

    const mismatches: Mismatch[] = [];

    for (const file of data.files) {
      const outcome = planned.outcomes.get(file.fileID);
      const want = files.get(file.fileID);

      invariant(outcome !== undefined && want !== undefined, `the plan missed ${file.fileID}`);

      const subject = await log.resolveShortID(tx, file.fileID);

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

      if (subject?.type !== FILE_SUBJECT_TYPE) {
        mismatches.push({ what: `code file ${file.fileID}`, detail: 'it was not imported' });
        continue;
      }

      const copy = await log.readAttachment(tx, subject.id);
      const events = await log.read(tx, { subject, limit: 1000 });

      const scope = events.find((event) => event.kind === CODE_KINDS.fileImported)?.clear?.[
        'scope'
      ];

      const sentScopes = events
        .filter((event) => event.kind === CODE_KINDS.sendImported)
        .map((event) => describeScope(event.clear?.['scope']))
        .toSorted();

      const wantScopes = outcome.sendScopes.toSorted();

      if (copy.kind !== 'present' || !Buffer.from(copy.bytes).equals(Buffer.from(want.content))) {
        mismatches.push({
          what: `code file ${file.fileID}`,
          detail: 'its copy differs from the history attachment',
        });
      }

      if (scope !== outcome.scope) {
        mismatches.push({
          what: `code file ${file.fileID}`,
          detail: `it sits in ${describeScope(scope)}, and v1 kept it in ${outcome.scope}`,
        });
      }

      if (sentScopes.join('\n') !== wantScopes.join('\n')) {
        mismatches.push({
          what: `code file ${file.fileID}`,
          detail: `v1 sent it to ${listScopes(wantScopes)}, and the imported send marks name ${listScopes(sentScopes)}`,
        });
      }
    }

    return mismatches;
  });
}

// A stored scope as text: a string as it is, and any other value as JSON, so a mismatch names it.
function describeScope(scope: unknown): string {
  return typeof scope === 'string' ? scope : (JSON.stringify(scope) ?? 'undefined');
}

function listScopes(scopes: readonly string[]): string {
  return scopes.length === 0 ? 'no thread' : scopes.join(', ');
}
