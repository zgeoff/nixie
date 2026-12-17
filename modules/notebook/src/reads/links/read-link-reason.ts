import type { ReadTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { parseLinkedPayload } from '../../state/parse-linked-payload.ts';
import type { NotebookScope } from '../../types.ts';

// Opens a link's reason from its sealed notebook.linked event. A link row exists only while its
// event is present, so an erased or damaged payload fails the call with the event named.
export async function readLinkReason(
  tx: ReadTx<NotebookScope>,
  linkID: string,
): Promise<string | null> {
  const opened = await tx.readPayload(linkID);

  return match(opened)
    .with({ kind: 'present' }, (present) => {
      const parsed = parseLinkedPayload(present.payload);

      if (parsed === null) {
        throw new Error(`notebook link ${linkID} holds no link`);
      }

      return parsed.reason;
    })
    .with({ kind: 'erased' }, () => {
      throw new Error(`notebook link ${linkID} is erased but still listed`);
    })
    .with({ kind: 'damaged' }, (damaged) => {
      throw new Error(`notebook link ${linkID} is damaged: ${damaged.detail}`);
    })
    .exhaustive();
}
