// SQLite binds at most 32,766 variables to one statement, and a chunk binds at most 2 for each item.
const ITEMS_PER_STATEMENT = 500;

// The rows of every item, read with one statement for each chunk of the distinct items, in order.
export async function readByChunk<Item, Row>(
  items: readonly Item[],
  readChunk: (chunk: readonly Item[]) => Promise<readonly Row[]>,
): Promise<Row[]> {
  const distinct = [...new Set(items)];
  const rows: Row[] = [];

  for (let start = 0; start < distinct.length; start += ITEMS_PER_STATEMENT) {
    const read = await readChunk(distinct.slice(start, start + ITEMS_PER_STATEMENT));

    for (const row of read) {
      rows.push(row);
    }
  }

  return rows;
}
