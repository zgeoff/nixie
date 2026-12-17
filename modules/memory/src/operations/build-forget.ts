import { operation } from '@heynixie/core';
import type { Operation } from '@heynixie/core';
import { ITEM_SUBJECT_TYPE } from '../constants.ts';
import { parseItemVersionInput } from '../inputs/parse-item-version-input.ts';
import type { MemorySearch } from '../search/create-memory-search.ts';
import type { ForgetOutput, ItemVersionInput } from '../types.ts';
import { pickVersionRefusal } from './pick-version-refusal.ts';
import { readItem } from './read-item.ts';

// Erases every event of the item, and every event that copies it, such as an imported quote. The
// item's words and vectors leave process memory at once; a rolled back forget puts them back on the
// next search.
export function buildForget(search: MemorySearch): Operation<ItemVersionInput, ForgetOutput> {
  return operation<ItemVersionInput, ForgetOutput>({
    parse: parseItemVersionInput,

    run(tx, input) {
      const row = readItem(tx, input.item);
      const stale = pickVersionRefusal(input.item, row, input.version);

      if (row === undefined || stale !== undefined) {
        return stale ?? { kind: 'refused', code: 'NOT_FOUND', message: `no item ${input.item}` };
      }

      tx.erase({ subject: { type: ITEM_SUBJECT_TYPE, id: row.itemID } });
      search.remove(row.itemID);

      return { kind: 'forgotten', itemID: row.itemID };
    },
  });
}
