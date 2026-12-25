import type { CodeImportRun, CodeImportSend } from '@heynixie/code/import';
import type { SubjectRef } from '@heynixie/events';
import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import invariant from 'tiny-invariant';
import { pickCodeScope } from './pick-code-scope.ts';
import type {
  CodePlan,
  FileOutcome,
  StagedFile,
  StagedInputs,
  StagedRecord,
  V1CodeFile,
  V1CodeSource,
} from './types.ts';

export interface CodePlanInputs {
  readonly source: V1CodeSource;

  // what the staged history holds for each v1 file, by its v1 ID
  readonly staged: ReadonlyMap<string, StagedFile>;

  // what each program had read, by the sequence of its tool result, with no entry when nothing says
  readonly stagedInputs: ReadonlyMap<number, StagedInputs>;

  // which results of programs that wrote no file the staged history holds, by sequence
  readonly stagedFinishes: ReadonlySet<number>;

  // what the staged history holds of each v1 send's own record, by its sequence
  readonly sendRecords: ReadonlyMap<number, StagedRecord>;
  readonly assistantID: string;

  // the staged history event of each v1 record, which each copy names as its source
  readonly eventIDOf: (sequence: number) => string;
  readonly newID: () => string;
  readonly newRunShortID: () => string;
}

const REASONS = {
  forgotten: 'v1 had forgotten the tool result that held the file',
  discarded: 'v1 discarded the key of the tool result that held the file as routine cleanup',
  lost: "the key of the tool result that held the file is gone, with no forget behind it, so the file can't be read",
  offThread: 'the file sat on a v1 thread that is neither the conversation nor a task',
  sendLeftOut: 'the send showed a file that was left out',
  sendOffThread:
    'the send showed the file on a v1 thread that is neither the conversation nor a task',
  sendForgotten: 'v1 had forgotten the record of the send',
} as const;

const CONVERSATION_THREAD = 'conversation';

// One run per v1 tool result that wrote files, and one mark per v1 send of a copied file. A file
// whose history is gone, a send the owner forgot, and either on a thread nixie keeps no files for, is
// left out with its reason, and so is each send of a left-out file.
export function collectCodePlan(inputs: CodePlanInputs): CodePlan {
  const runs: CodeImportRun[] = [];

  const copied = new Map<string, { readonly fileID: string; readonly scope: string }>();

  const left = { forgotten: 0, discarded: 0, lost: 0, offThread: 0 };

  const filesByTask = new Map<string, number>();
  const outcomes = new Map<string, FileOutcome>();

  let bytesCopied = 0;
  let filesWithoutPath = 0;
  let streamsWithoutInputs = 0;
  let runsWithoutInputs = 0;

  for (const [sequence, files] of groupBySequence(inputs.source.files)) {
    const record = inputs.source.records.get(sequence);

    invariant(
      record !== undefined && record.thread !== null && record.thread !== '',
      `check refuses a code file with no record at ${String(sequence)}`,
    );

    const isOnThread = isKnownThread(record.thread, inputs.source.taskIDs);
    const runID = inputs.newID();
    const runFiles: CodeImportRun['files'][number][] = [];

    for (const file of files) {
      const staged = inputs.staged.get(file.fileID);

      invariant(staged !== undefined, `run reads every staged file, and missed ${file.fileID}`);

      if (staged.kind !== 'present') {
        left[staged.kind] += 1;

        outcomes.set(file.fileID, { kind: 'left-out', reason: REASONS[staged.kind] });
        continue;
      }

      if (!isOnThread) {
        left.offThread += 1;

        outcomes.set(file.fileID, { kind: 'left-out', reason: REASONS.offThread });
        continue;
      }

      const isStream = staged.stream !== null;
      const path = isStream ? `.${staged.stream}` : (staged.path ?? file.fileID);
      const fileID = inputs.newID();

      runFiles.push({
        fileID,
        shortID: file.fileID,
        path,
        isStream,
        mediaType: file.mediaType,
        content: staged.content,
      });

      copied.set(file.fileID, { fileID, scope: pickCodeScope(record.thread) });

      if (record.thread !== CONVERSATION_THREAD) {
        filesByTask.set(record.thread, (filesByTask.get(record.thread) ?? 0) + 1);
      }

      bytesCopied += staged.content.byteLength;
      filesWithoutPath += staged.path === null && !isStream ? 1 : 0;
    }

    if (runFiles.length > 0) {
      const staged = inputs.stagedInputs.get(sequence);

      streamsWithoutInputs +=
        staged === undefined ? runFiles.filter((file) => file.isStream).length : 0;

      const references = collectReferences(staged, copied);
      const hasStream = runFiles.some((file) => file.isStream);
      const isLeftBehind = staged === undefined || (references.length > 0 && !hasStream);

      runsWithoutInputs += isLeftBehind ? 1 : 0;

      runs.push({
        runID,
        shortID: inputs.newRunShortID(),
        scope: pickCodeScope(record.thread),
        atMs: record.recordedAtMs,
        actorID: inputs.assistantID,
        sourceEventID: inputs.eventIDOf(sequence),
        inputs: references,
        files: runFiles,
      });
    }
  }

  // A program that wrote no file gets no run, so nothing links what it printed to what it read.
  runsWithoutInputs += [...inputs.stagedFinishes].filter((sequence) => {
    const staged = inputs.stagedInputs.get(sequence);

    return staged === undefined || collectReferences(staged, copied).length > 0;
  }).length;

  const sends: CodeImportSend[] = [];

  const sendScopes = new Map<string, string[]>();

  const sendsLeft = {
    sendLeftOut: 0,
    sendOffThread: 0,
    sendForgotten: 0,
  };

  for (const send of inputs.source.sends) {
    const file = copied.get(send.fileID);
    const record = inputs.source.records.get(send.sequence);
    const sendRecord = inputs.sendRecords.get(send.sequence);

    invariant(
      record !== undefined && sendRecord !== undefined,
      `check refuses a send with no record at ${String(send.sequence)}`,
    );

    if (file === undefined) {
      sendsLeft.sendLeftOut += 1;
      continue;
    }

    // v1 showed a sent file from its send row alone, so only the owner's forget hides it.
    if (sendRecord === 'forgotten') {
      sendsLeft.sendForgotten += 1;
      continue;
    }

    if (!isKnownThread(send.thread, inputs.source.taskIDs)) {
      sendsLeft.sendOffThread += 1;
      continue;
    }

    sendScopes.set(send.fileID, [
      ...(sendScopes.get(send.fileID) ?? []),
      pickCodeScope(send.thread),
    ]);

    sends.push({
      fileID: file.fileID,
      scope: pickCodeScope(send.thread),
      atMs: record.recordedAtMs,
      actorID: inputs.assistantID,
      sourceEventID: inputs.eventIDOf(send.sequence),
    });
  }

  for (const [v1FileID, file] of copied) {
    outcomes.set(v1FileID, {
      kind: 'copied',
      scope: file.scope,
      sendScopes: sendScopes.get(v1FileID) ?? [],
    });
  }

  const sendsLeftOut = Object.values(sendsLeft).reduce((sum, rows) => sum + rows, 0);

  return {
    plan: { runs, sends },
    counts: {
      runs: runs.length,
      files: copied.size,
      sends: sends.length,
      bytesCopied,
      filesWithoutPath,
      streamsWithoutInputs,
      runsWithoutInputs,
      filesForgotten: left.forgotten,
      filesDiscarded: left.discarded,
      filesLost: left.lost,
      filesOffThread: left.offThread,
      sendsLeftOut,
    },
    accounted: {
      code_files: {
        kind: 'rows',
        imported: copied.size,
        skipped: left.forgotten + left.discarded + left.offThread,
        pending: 0,
        unrepresentable: left.lost,
      },
      code_file_sends: {
        kind: 'rows',
        imported: sends.length,
        skipped: sendsLeftOut,
        pending: 0,
        unrepresentable: 0,
      },
    },
    outcomes,
    filesByTask,
    excluded: [
      ...(['forgotten', 'discarded', 'lost', 'offThread'] as const)
        .filter((reason) => left[reason] > 0)
        .map((reason) => ({ table: 'code_files', rows: left[reason], reason: REASONS[reason] })),
      ...(['sendLeftOut', 'sendOffThread', 'sendForgotten'] as const)
        .filter((reason) => sendsLeft[reason] > 0)
        .map((reason) => ({
          table: 'code_file_sends',
          rows: sendsLeft[reason],
          reason: REASONS[reason],
        })),
    ],
  };
}

function groupBySequence(files: readonly V1CodeFile[]): ReadonlyMap<number, V1CodeFile[]> {
  const groups = new Map<number, V1CodeFile[]>();

  for (const file of files) {
    groups.set(file.sequence, [...(groups.get(file.sequence) ?? []), file]);
  }

  return groups;
}

function isKnownThread(thread: string, taskIDs: ReadonlySet<string>): boolean {
  return thread === CONVERSATION_THREAD || taskIDs.has(thread);
}

// The copied files and the imported notes that a program read, none when nothing says what it read.
function collectReferences(
  read: StagedInputs | undefined,
  copied: ReadonlyMap<string, { readonly fileID: string }>,
): SubjectRef[] {
  const readFiles = (read?.fileIDs ?? []).flatMap((v1FileID) => {
    const file = copied.get(v1FileID);

    return file === undefined ? [] : [{ type: FILE_SUBJECT_TYPE, id: file.fileID }];
  });

  return [...readFiles, ...(read?.subjects ?? [])];
}
