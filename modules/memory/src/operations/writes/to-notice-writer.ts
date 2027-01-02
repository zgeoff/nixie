import type { ApplyTx, NoIntent } from '@heynixie/kernel';
import { ACTION_SOURCE_TYPE, NOTICE_ACTION_ROLE } from '../../constants.ts';
import type { MemoryScope, VersionWriter } from '../../types.ts';

type Tx = ApplyTx<MemoryScope, NoIntent>;

// A change can leave the version untouched. Link its own event to the action without quoting
// the action's result, so its expiry never erases the fact.
export function toNoticeWriter(tx: Tx, maker: VersionWriter): Tx {
  if (maker.byOwner) {
    return tx;
  }

  const reference = {
    role: NOTICE_ACTION_ROLE,
    target: { type: ACTION_SOURCE_TYPE, id: tx.action.id },
  };

  return {
    ...tx,
    append: (event) =>
      tx.append({ ...event, references: [...(event.references ?? []), reference] }),
  };
}
