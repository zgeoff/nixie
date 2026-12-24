import type { SubjectRef } from '@heynixie/events';
import type { ImportRecord } from '@heynixie/events/import';
import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import { buildFileImport, buildOpenedImport } from '@heynixie/files/import';
import { CODE_KINDS, RUN_SUBJECT_TYPE, SEND_SUBJECT_TYPE } from '../constants.ts';

export interface CodeImportFile {
  readonly fileID: string;

  // the ID the model already saw for the file, kept so earlier messages still name it
  readonly shortID: string;
  readonly path: string;

  // Whether it is a stream of the program that the earlier system kept whole. No list of files
  // shows one.
  readonly isStream: boolean;
  readonly mediaType: string;
  readonly content: Uint8Array;
}

// One run copied from an earlier system, with the files it wrote. The source is the one history
// event the run came from: forgetting the run erases that event too, and nothing else of history.
export interface CodeImportRun {
  readonly runID: string;
  readonly shortID: string;

  // the thread that opens the run's files, such as conversation or tasks/<taskID>
  readonly scope: string;
  readonly atMs: number;
  readonly actorID: string;
  readonly sourceEventID: string;

  // What the program read. A kept stream may repeat it, so a forget of one takes the stream.
  readonly inputs: readonly SubjectRef[];
  readonly files: readonly CodeImportFile[];
}

// A file the earlier system already showed in a thread. The thread may open it, and it counts as
// sent, and nothing is sent again.
export interface CodeImportSend {
  readonly fileID: string;
  readonly scope: string;
  readonly atMs: number;
  readonly actorID: string;

  // the history event of the earlier system's send, which forgetting the file erases too
  readonly sourceEventID: string;
}

export interface CodeImportPlan {
  readonly runs: readonly CodeImportRun[];
  readonly sends: readonly CodeImportSend[];
}

// The sealed bytes of one imported file, for the import to put where the files service keeps them.
export interface CodeImportContent {
  readonly fileID: string;
  readonly sealed: Uint8Array;
}

export interface CodeImportEvents {
  readonly records: readonly ImportRecord[];
  readonly contents: readonly CodeImportContent[];
}

// The events that hold the imported runs, the files they wrote and the threads each was sent to,
// each with a fresh event ID, for the event log's import to write in order.
export function buildCodeImportEvents(plan: CodeImportPlan, newID: () => string): CodeImportEvents {
  const contents: CodeImportContent[] = [];

  const runs = plan.runs.flatMap((run) => {
    const runRef = { type: RUN_SUBJECT_TYPE, id: run.runID };
    const copiedFrom = { role: 'copied-from', target: { type: 'event', id: run.sourceEventID } };

    const ran: ImportRecord = {
      eventID: newID(),
      atMs: run.atMs,
      actorID: run.actorID,
      kind: CODE_KINDS.runImported,
      subject: runRef,
      shortID: run.shortID,
      references: [copiedFrom],
      clear: {
        files: run.files.map((file) => file.fileID),
        streams: run.files.filter((file) => file.isStream).map((file) => file.fileID),
      },
      content: { kind: 'present', payload: {} },
    };

    // The list of files puts the last saved first, so the first file is saved last.
    const files = run.files.toReversed().flatMap((file) => {
      const imported = buildFileImport(
        {
          fileID: file.fileID,
          shortID: file.shortID,
          name: file.path.replace(/^out\//u, ''),
          mediaType: file.mediaType,
          content: file.content,
          feature: 'code',
          threadIDs: [run.scope],
          atMs: run.atMs,
          actorID: run.actorID,
          references: [
            { role: 'copies', target: runRef },
            ...(file.isStream ? run.inputs.map((target) => ({ role: 'copies', target })) : []),
            copiedFrom,
          ],
          ...(file.isStream ? { isListed: false } : {}),
        },
        newID,
      );

      contents.push({ fileID: file.fileID, sealed: imported.sealed });

      return imported.records;
    });

    return [ran, ...files];
  });

  const runOf = new Map(
    plan.runs.flatMap((run) => run.files.map((file) => [file.fileID, run.runID] as const)),
  );

  const sends = plan.sends.flatMap((send): ImportRecord[] => {
    const runID = runOf.get(send.fileID);

    const opened = buildOpenedImport(
      {
        fileID: send.fileID,
        threadID: send.scope,
        atMs: send.atMs,
        actorID: send.actorID,
        references: [
          { role: 'copies', target: { type: FILE_SUBJECT_TYPE, id: send.fileID } },
          { role: 'copied-from', target: { type: 'event', id: send.sourceEventID } },
        ],
      },
      newID,
    );

    // It names no history event, because forgetting the run must leave the earlier system's own record
    // of the send.
    const sent: ImportRecord = {
      eventID: newID(),
      atMs: send.atMs,
      actorID: send.actorID,
      kind: CODE_KINDS.fileSent,
      subject: { type: SEND_SUBJECT_TYPE, id: newID() },
      references: [
        {
          role: 'copies',
          target:
            runID === undefined
              ? { type: FILE_SUBJECT_TYPE, id: send.fileID }
              : { type: RUN_SUBJECT_TYPE, id: runID },
        },
      ],
      clear: { file: send.fileID },
      content: { kind: 'present', payload: {} },
    };

    return [opened, sent];
  });

  return { records: [...runs, ...sends], contents };
}
