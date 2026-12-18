import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import type { Files } from '@heynixie/files';
import type { SubjectRef } from '@heynixie/kernel';
import { LOOP_REQUEST_TYPE, LOOP_THREAD_TYPE, REQUEST_COPIED } from '../constants.ts';
import type { LoopRecord } from '../state/types.ts';
import type { StepRun } from '../turn/types.ts';

export interface CopiedRequest {
  readonly turnID: string;
  readonly requestID: string;
  readonly body: Uint8Array;
}

// Keeps the bytes that leave for the provider. The copy goes with the thread, and with anything the
// request quotes.
export async function writeRequestCopy(
  run: StepRun,
  files: Files,
  copied: CopiedRequest,
): Promise<void> {
  const threadID = run.thread.threadID;

  const staged = await files.stage({
    name: `request-${copied.requestID}.json`,
    mediaType: 'application/json',
    bytes: copied.body,
  });

  const quoted = [{ type: LOOP_THREAD_TYPE, id: threadID }, ...collectQuoted(run.records)];

  await run.ctx.write(async (tx) => {
    const copy = { type: LOOP_REQUEST_TYPE, id: tx.newID() } as const;

    const file = await files.keep(tx.wired, staged, { copies: [copy, ...quoted] });

    await tx.append({
      kind: REQUEST_COPIED,
      subject: copy,
      clear: {
        threadID,
        turnID: copied.turnID,
        requestID: copied.requestID,
        fileID: file.id,
        bytes: file.bytes,
      },
      references: quoted.map((target) => ({ role: 'copies', target })),
    });
  });
}

// Everything the transcript says its words came from, once each.
function collectQuoted(records: readonly LoopRecord[]): readonly SubjectRef[] {
  const found = new Map<string, SubjectRef>();

  for (const record of records) {
    const sources = [
      ...('source' in record ? [record.source] : []),
      ...('sources' in record ? record.sources : []),
      ...pickFileIDs(record).map((id) => ({ type: FILE_SUBJECT_TYPE, id })),
      ...('reply' in record && record.reply !== null ? [record.reply] : []),
    ];

    for (const source of sources) {
      found.set(`${source.type}/${source.id}`, { type: source.type, id: source.id });
    }
  }

  return [...found.values()];
}

function pickFileIDs(record: LoopRecord): readonly string[] {
  return 'fileIDs' in record ? (record.fileIDs ?? []) : [];
}
