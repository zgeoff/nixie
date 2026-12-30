import type { WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { OVER_UNTIL_MS, WAIT_KINDS, WAIT_SUBJECT_TYPE } from '../constants.ts';
import { pickColumnKind } from '../runs/pick-allowed.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import { SUBJECT_LIST } from '../state/thread-schemas.ts';
import type { ThreadsScope } from '../types.ts';

interface ImportedWait {
  readonly waitID: string;
  readonly inboxID: string | null;
  readonly briefID?: string;
}

export async function writeImportedWait(
  tx: WriteTx<ThreadsScope>,
  input: ImportedWait,
): Promise<void> {
  const subject = { type: WAIT_SUBJECT_TYPE, id: input.waitID } as const;

  if (input.inboxID === null) {
    await tx.append({ kind: WAIT_KINDS.untilSet, subject, clear: { untilMs: OVER_UNTIL_MS } });

    return;
  }

  const thread = await readThreadRow(tx, input.inboxID);

  invariant(thread?.state === 'open', 'the converted trigger has an open ordinary inbox');

  await tx.append({
    kind: WAIT_KINDS.imported,
    subject,
    clear: {
      inboxID: input.inboxID,
      kind: pickColumnKind(thread),
      cause: SUBJECT_LIST.parse(JSON.parse(thread.cause)),
      briefID: input.briefID ?? null,
    },
  });
}
