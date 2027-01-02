import type { ReadTx } from '@heynixie/kernel';
import { isApprovedBinding, parseSites } from '@heynixie/secrets';
import type { ModelsScope } from '../types.ts';
import type { GrantRow, Purpose } from './types.ts';

export async function readHasApproval(tx: ReadTx<ModelsScope>, grant: GrantRow, use: Purpose) {
  const opened = await tx.readPayload(grant.event_id);

  const approved = opened.kind === 'present' ? parseSites(opened.payload['sites']) : null;

  return isApprovedBinding(approved, use.sites);
}
