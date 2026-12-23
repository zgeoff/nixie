// Rows of red pixels as a PNG holds them, each led by the byte that says it has no filter. The red of a
// pixel is its number in reading order.
export function buildRedRows(width: number, height: number): Uint8Array {
  const rows: number[] = [];

  for (let row = 0; row < height; row += 1) {
    rows.push(0);

    for (let column = 0; column < width; column += 1) {
      rows.push(row * width + column, 0, 0, 255);
    }
  }

  return Uint8Array.from(rows);
}
