interface SheetRange {
  readonly title: string;
  readonly firstColumn: number;
  readonly lastColumn: number | undefined;
  readonly firstRow: number;
  readonly lastRow: number | undefined;
}

export function pickSheetRange(titles: readonly string[], a1: string): SheetRange | null {
  const separator = a1.lastIndexOf('!');
  const sheet = separator === -1 ? a1 : a1.slice(0, separator);

  const title =
    sheet.startsWith("'") && sheet.endsWith("'") ? sheet.slice(1, -1).replaceAll("''", "'") : sheet;

  const standalone = separator === -1 && titles.includes(title);
  const selected = separator !== -1 || standalone ? title : titles[0];
  const cells = standalone ? '' : a1.slice(separator + 1);

  const match =
    /^(?<startColumn>[A-Z]*)(?<startRow>\d*)(?::(?<endColumn>[A-Z]*)(?<endRow>\d*))?$/iu.exec(
      cells,
    );

  if (selected === undefined || !titles.includes(selected) || match === null) {
    return null;
  }

  const [, startColumn = '', startRow = '', endColumn, endRow = ''] = match;
  const isSingleCell = endColumn === undefined && startColumn !== '' && startRow !== '';
  const firstColumn = toColumn(startColumn) ?? 0;
  const firstRow = startRow === '' ? 0 : Number(startRow) - 1;
  const lastColumn = isSingleCell ? firstColumn : toColumn(endColumn);
  const boundedRow = endRow === '' ? undefined : Number(endRow) - 1;
  const lastRow = isSingleCell ? firstRow : boundedRow;

  return firstRow < 0 ||
    (lastRow !== undefined && lastRow < firstRow) ||
    (lastColumn !== undefined && lastColumn < firstColumn)
    ? null
    : { title: selected, firstColumn, lastColumn, firstRow, lastRow };
}

function toColumn(letters: string | undefined): number | undefined {
  if (letters === undefined || letters === '') {
    return undefined;
  }

  let column = 0;

  for (const letter of letters.toUpperCase()) {
    column = column * 26 + (letter.codePointAt(0) ?? 0) - 64;
  }

  return column - 1;
}
