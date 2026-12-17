import type { KernelReadTx, KernelWriteTx } from '../../kernel-parts.ts';
import type { SendRow } from '../types.ts';

export function readSendRow(
  ktx: KernelReadTx | KernelWriteTx,
  sendID: string,
): Promise<SendRow | undefined> {
  return ktx.db
    .selectFrom('kernel_sends')
    .selectAll()
    .where('send_id', '=', sendID)
    .executeTakeFirst();
}
