import type { PayloadOpened, ReadTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { linkPayloadSchema } from '../state/parse-link-clear.ts';
import type { LinksTable, NotebookScope } from '../types.ts';

export interface LinkReason {
  readonly reason: string | null;
  readonly isReasonDamaged?: true;
  readonly isReasonHidden?: true;
}

// The reason of each link, by the link's event. One that can't be read is marked, so the link still
// shows.
export async function readLinkReasons(
  tx: ReadTx<NotebookScope>,
  links: readonly LinksTable[],
): Promise<ReadonlyMap<string, LinkReason>> {
  const opened = await tx.readPayloads(links.map((link) => link.event_id));

  return new Map([...opened].map(([eventID, payload]) => [eventID, toLinkReason(payload)]));
}

function toLinkReason(opened: PayloadOpened): LinkReason {
  return match(opened)
    .with({ kind: 'present' }, (present) => {
      const parsed = linkPayloadSchema.safeParse(present.payload);

      return parsed.success
        ? { reason: parsed.data.reason }
        : { reason: null, isReasonDamaged: true as const };
    })
    .with({ kind: 'damaged' }, () => ({ reason: null, isReasonDamaged: true as const }))
    .with({ kind: 'erased' }, () => ({ reason: null }))
    .exhaustive();
}
