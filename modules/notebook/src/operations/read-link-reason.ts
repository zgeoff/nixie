import type { WriteTx } from '@heynixie/core';
import { match } from 'ts-pattern';
import { parseNotebookEvent } from '../state/parse-notebook-event.ts';

// Opens a link's reason from its sealed notebook.linked event. A link row exists only while its
// event is present, so an erased or damaged payload fails the call with the event named.
export function readLinkReason(tx: WriteTx, linkID: string): string | null {
  const opened = tx.readPayload(linkID);

  return match(opened)
    .with({ kind: 'present' }, (present) => {
      const parsed = parseNotebookEvent('notebook.linked', present.payload);

      if (parsed.kind === 'invalid' || parsed.input.kind !== 'notebook.linked') {
        throw new Error(`notebook link ${linkID} holds no link`);
      }

      return parsed.input.payload.reason;
    })
    .with({ kind: 'erased' }, () => {
      throw new Error(`notebook link ${linkID} is erased but still listed`);
    })
    .with({ kind: 'damaged' }, (damaged) => {
      throw new Error(`notebook link ${linkID} is damaged: ${damaged.detail}`);
    })
    .exhaustive();
}
