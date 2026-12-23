import { OPERATION_LIST, USE_LIMIT_LIST } from '../state/thread-schemas.ts';
import type { WaitGrant } from './pick-wait-triggers.ts';
import type { WaitRow } from './types.ts';

export function toWaitGrant(
  row: Pick<WaitRow, 'kind' | 'operations' | 'ceiling_kind' | 'ceiling_withheld' | 'only_uses'>,
): WaitGrant {
  return {
    kind: row.kind,
    operations: row.operations === null ? null : OPERATION_LIST.parse(JSON.parse(row.operations)),
    ceiling:
      row.ceiling_kind === null
        ? null
        : {
            kind: row.ceiling_kind,
            withheld: OPERATION_LIST.parse(JSON.parse(row.ceiling_withheld)),
          },
    onlyUses: USE_LIMIT_LIST.parse(JSON.parse(row.only_uses)),
  };
}
