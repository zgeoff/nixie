import type { WriteTx } from '@heynixie/kernel';
import type { Sites } from '@heynixie/secrets';
import { z } from 'zod';
import type { ModelsScope } from '../types.ts';
import { ACCOUNT_KINDS } from './accounts-projection.ts';

interface Grant {
  readonly connectionID: string;
  readonly purpose: string;
  readonly actionID: string | null;
  readonly importedEventID: string | null;
  readonly sites: Sites;
}

export async function writeGrant(tx: WriteTx<ModelsScope>, grant: Grant) {
  const { sites, ...clear } = grant;
  const subject = tx.newSubject('models.permission');

  await tx.append({
    kind: ACCOUNT_KINDS.allowed,
    subject,
    clear,
    payload: { sites: z.json().parse(sites) },
  });

  return subject;
}
