import { useQueries } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runRead } from '../../system/act/run-read.ts';
import type { ShownItem } from '../../system/modules/types.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { formatShownMemory } from './format-shown-memory.ts';

export interface MemoryShownItemsProps {
  readonly items: readonly ShownItem[];
}

// The most items that one read answers.
const batchSize = 50;

// The memories that a turn showed the model, each with its first line. One opens to its whole text as
// it was then.
export function MemoryShownItems(props: MemoryShownItemsProps): ReactNode {
  const nixie = useNixieClient();
  const itemIDs = [...new Set(props.items.map((item) => item.id))];

  const reads = useQueries({
    queries: splitBatches(itemIDs).map((batch) => {
      const input = { itemIDs: batch, includeHistory: true, limit: batchSize };

      // a memory you forgot since must not show its words from the last opening
      return {
        queryKey: [...buildOperationKey('memory.recall'), input],
        queryFn: () => runRead(nixie, 'memory.recall', input),
        gcTime: 0,
      };
    }),
  });

  // A read that runs again or failed may still hold the words of a memory forgotten since.
  const settled = reads.map((read) => (read.isSuccess && !read.isFetching ? read.data : null));

  return (
    <ul className={css({ paddingInlineStart: '4' })}>
      {props.items.map((item) => {
        const batch = Math.floor(itemIDs.indexOf(item.id) / batchSize);

        const shown = formatShownMemory(
          item,
          settled[batch] ?? null,
          reads[batch]?.isError === true,
        );

        return (
          <li key={`${item.id}@${item.version}`}>
            <details>
              <summary className={css({ cursor: 'pointer' })}>{shown.line}</summary>
              <p className={css({ whiteSpace: 'pre-wrap' })}>{shown.text}</p>
            </details>
          </li>
        );
      })}
    </ul>
  );
}

function splitBatches(ids: readonly string[]): readonly string[][] {
  return Array.from({ length: Math.ceil(ids.length / batchSize) }, (_, index) =>
    ids.slice(index * batchSize, (index + 1) * batchSize),
  );
}
