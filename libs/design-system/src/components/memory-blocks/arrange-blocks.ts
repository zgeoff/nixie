interface BlockSizes {
  readonly availableWidth: number;
  readonly gap: number;

  // how far each row above the first is set in
  readonly indent: number;
  readonly maxRows: number;

  // the width of the last block, which says how many are left out, or 0 for none
  readonly moreWidth: number;

  // the width of the empty place that shows how much room is left, or 0 for none
  readonly roomWidth: number;
  readonly widths: readonly number[];
}

interface BlockRows {
  readonly hiddenCount: number;

  // the lowest row first, each a list of places in `widths`
  readonly rows: readonly (readonly number[])[];
}

// Fills rows from the ground up, in order. The empty place and the last block share the top row, so
// blocks make way for them.
export function arrangeBlocks(sizes: BlockSizes): BlockRows {
  for (let count = sizes.widths.length; count > 0; count -= 1) {
    const hiddenCount = sizes.widths.length - count;

    const tail = [hiddenCount > 0 ? sizes.moreWidth : 0, sizes.roomWidth].filter(
      (width) => width > 0,
    );

    const rows = collectRows([...sizes.widths.slice(0, count), ...tail], sizes);

    if (rows.length <= sizes.maxRows) {
      return {
        hiddenCount,
        rows: rows.map((row) => row.filter((place) => place < count)),
      };
    }
  }

  return { hiddenCount: sizes.widths.length, rows: [] };
}

function collectRows(widths: readonly number[], sizes: BlockSizes): number[][] {
  const rows: number[][] = [];
  let used = 0;

  for (const [place, width] of widths.entries()) {
    const row = rows.at(-1);

    if (row !== undefined && used + sizes.gap + width <= sizes.availableWidth) {
      row.push(place);

      used += sizes.gap + width;
    } else {
      used = (rows.length === 0 ? 0 : sizes.indent) + width;

      rows.push([place]);
    }
  }

  return rows;
}
