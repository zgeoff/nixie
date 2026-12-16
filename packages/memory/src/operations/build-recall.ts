import { operation } from '@heynixie/core';
import type { Operation, WriteTx } from '@heynixie/core';
import { DEFAULT_MIN_SIMILARITY } from '../constants.ts';
import { parseRecallInput } from '../inputs/parse-recall-input.ts';
import type { MemorySearch } from '../search/create-memory-search.ts';
import { parseItemRow } from '../state/parse-item-row.ts';
import type { QueryVector, RecallInput, RecallOutput, RecalledItem } from '../types.ts';
import { readItem } from './read-item.ts';
import { readRecalledItem } from './read-recalled-item.ts';

// A query searches active items by keywords and, with an encoder, by meaning; prepare encodes the
// query before the transaction, and a failed encoding fails the call. Named items come back in the
// order named, retired ones too. With neither, recall lists the newest items.
export function buildRecall(
  search: MemorySearch,
): Operation<RecallInput, RecallOutput, QueryVector> {
  return operation<RecallInput, RecallOutput, QueryVector>({
    parse: parseRecallInput,

    prepare: (input) =>
      input.query === undefined ? Promise.resolve(null) : search.encodeQuery(input.query),

    run(tx, input, vector) {
      if (input.items !== undefined) {
        return readNamedItems(tx, input, input.items);
      }

      if (input.query !== undefined) {
        return readSearchedItems(tx, search, input, { query: input.query, vector });
      }

      return { kind: 'recalled', items: readListedItems(tx, input), missing: [] };
    },
  });
}

function readNamedItems(tx: WriteTx, input: RecallInput, names: readonly string[]): RecallOutput {
  const items: RecalledItem[] = [];
  const missing: string[] = [];

  for (const name of names) {
    const row = readItem(tx, name);
    const item = row === undefined ? undefined : readRecalledItem(tx, row, input);

    if (item === undefined) {
      missing.push(name);
    } else if (items.length < input.limit) {
      items.push(item);
    }
  }

  return { kind: 'recalled', items, missing };
}

interface EncodedQuery {
  readonly query: string;
  readonly vector: QueryVector;
}

function readSearchedItems(
  tx: WriteTx,
  search: MemorySearch,
  input: RecallInput,
  query: EncodedQuery,
): RecallOutput {
  const found = search.readMatches(tx, {
    ...query,
    limit: input.limit,
    minSimilarity: DEFAULT_MIN_SIMILARITY,
  });

  const items = found.matches.flatMap((match) => {
    const row = readItem(tx, match.key);

    const isWanted =
      row !== undefined && (input.subjects?.includes(row.subject ?? 'owner') ?? true);

    const { key: _key, ...scores } = match;
    const item = isWanted ? readRecalledItem(tx, row, { ...input, search: scores }) : undefined;

    return item === undefined ? [] : [item];
  });

  return {
    kind: 'recalled',
    items,
    missing: [],
    searchMode: found.mode,
    ...(found.fallback === undefined ? {} : { fallback: found.fallback }),
  };
}

function readListedItems(tx: WriteTx, input: RecallInput): readonly RecalledItem[] {
  const states = input.includeRetired ? ['active', 'retired'] : ['active'];
  const subjects = input.subjects ?? ['owner', 'shared', 'self'];

  const rows = tx.all(
    `SELECT * FROM memory_items
      WHERE state IN (${states.map(() => '?').join(', ')})
        AND subject IN (${subjects.map(() => '?').join(', ')})
      ORDER BY edited_at_ms DESC, item_id LIMIT ?`,
    ...states,
    ...subjects,
    input.limit,
  );

  return rows.flatMap((row) => {
    const item = readRecalledItem(tx, parseItemRow(row), input);

    return item === undefined ? [] : [item];
  });
}
