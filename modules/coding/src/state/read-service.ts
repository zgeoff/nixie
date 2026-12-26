import type { ActionID, ReadTx } from '@heynixie/kernel';
import { toTagged } from '@zgeoff/std';
import { z } from 'zod';
import type { CodingScope, ConnectedService } from '../types.ts';

const targets = z.array(z.string());

export async function readService(tx: ReadTx<CodingScope>): Promise<ConnectedService | null> {
  const row = await tx.db.selectFrom('coding_service').selectAll().executeTakeFirst();

  return row === undefined
    ? null
    : {
        serviceID: row.service_id,
        url: row.url,
        origin: row.origin,
        within: row.within_range,
        targets: targets.parse(JSON.parse(row.targets)),
        agent: row.agent,
        principal: row.principal,
        keyRef: row.key_ref,
        connectedBy: toTagged<ActionID>(row.connected_by),
        cursor: row.cursor,
        keyRefused: row.key_refused,
      };
}
