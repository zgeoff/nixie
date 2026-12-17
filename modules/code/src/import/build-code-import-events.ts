import type { ImportRecord } from '@heynixie/events/import';
import { CODE_KINDS, FILE_SUBJECT_TYPE, RUN_SUBJECT_TYPE } from '../constants.ts';

export interface CodeImportFile {
  readonly fileID: string;

  // the ID the model already saw for the file, kept so earlier messages still name it
  readonly shortID: string;
  readonly path: string;
  readonly mediaType: string;
  readonly content: Uint8Array;
}

// One run copied from an earlier system, with the files it wrote. The source is the one history
// event the run came from: forgetting the run erases that event too, and nothing else of history.
export interface CodeImportRun {
  readonly runID: string;
  readonly shortID: string;

  // the thread that keeps the run's files, such as conversation or tasks/<taskID>
  readonly scope: string;
  readonly atMs: number;
  readonly actorID: string;
  readonly sourceEventID: string;
  readonly files: readonly CodeImportFile[];
}

// A file the earlier system already showed in a thread: only its mark, so nothing is sent again.
export interface CodeImportSend {
  readonly fileID: string;
  readonly runID: string;
  readonly scope: string;
  readonly atMs: number;
  readonly actorID: string;
  readonly name: string;

  // the history event of the earlier system's send, which forgetting the run erases too
  readonly sourceEventID: string;
}

export interface CodeImportPlan {
  readonly runs: readonly CodeImportRun[];
  readonly sends: readonly CodeImportSend[];
}

// The events that hold the imported runs, files and sends, each with a fresh event ID, for the
// event log's import to write in order.
export function buildCodeImportEvents(
  plan: CodeImportPlan,
  newID: () => string,
): readonly ImportRecord[] {
  const runs = plan.runs.flatMap((run) => buildRunEvents(run, newID));

  const sends = plan.sends.map((send): ImportRecord => ({
    eventID: newID(),
    atMs: send.atMs,
    actorID: send.actorID,
    kind: CODE_KINDS.sendImported,
    subject: { type: FILE_SUBJECT_TYPE, id: send.fileID },
    references: [
      { role: 'copies', target: { type: RUN_SUBJECT_TYPE, id: send.runID } },
      { role: 'copied-from', target: { type: 'event', id: send.sourceEventID } },
    ],
    clear: { scope: send.scope },
    content: { kind: 'present', payload: { name: send.name, caption: '' } },
  }));

  return [...runs, ...sends];
}

function buildRunEvents(run: CodeImportRun, newID: () => string): ImportRecord[] {
  const runRef = { type: RUN_SUBJECT_TYPE, id: run.runID };

  const files = run.files.map((file): ImportRecord => ({
    eventID: newID(),
    atMs: run.atMs,
    actorID: run.actorID,
    kind: CODE_KINDS.fileImported,
    subject: { type: FILE_SUBJECT_TYPE, id: file.fileID },
    shortID: file.shortID,
    references: [
      { role: 'copies', target: runRef },
      { role: 'copied-from', target: { type: 'event', id: run.sourceEventID } },
    ],
    clear: {
      scope: run.scope,
      runID: run.runID,
      bytes: file.content.byteLength,
      mediaType: file.mediaType,
    },
    content: {
      kind: 'present',
      payload: { path: file.path },
      attachments: [{ attachmentID: file.fileID, bytes: file.content }],
    },
  }));

  return [
    {
      eventID: newID(),
      atMs: run.atMs,
      actorID: run.actorID,
      kind: CODE_KINDS.runImported,
      subject: runRef,
      shortID: run.shortID,
      references: [{ role: 'copied-from', target: { type: 'event', id: run.sourceEventID } }],
      clear: { scope: run.scope },
      content: { kind: 'present', payload: {} },
    },
    ...files,
  ];
}
