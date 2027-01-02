import { USE_LIMIT_LIST } from '../state/thread-schemas.ts';
import type { WaitGrant } from './pick-wait-triggers.ts';
import type { WaitRow } from './types.ts';

export function toWaitGrant(row: Pick<WaitRow, 'kind' | 'ceiling_kind' | 'only_uses'>): WaitGrant {
  return {
    kind: row.kind,
    ceilingKind: row.ceiling_kind,
    onlyUses: USE_LIMIT_LIST.parse(JSON.parse(row.only_uses)),
  };
}
