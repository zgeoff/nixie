import { expect, test } from 'bun:test';
import { buildRedRows } from '../test-utils/build-red-rows.ts';
import { encodePNG } from './encode-png.ts';
import { readPNGRows } from './read-png-rows.ts';

test('#readPNGRows reads the box alone', async () => {
  const png = await encodePNG({ width: 4, height: 3, rows: buildRedRows(4, 3) });
  const read = await readPNGRows(png, () => ({ left: 1, top: 1, width: 2, height: 2 }));

  expect(read).toStrictEqual({
    width: 2,
    height: 2,
    rows: Uint8Array.of(0, 5, 0, 0, 255, 6, 0, 0, 255, 0, 9, 0, 0, 255, 10, 0, 0, 255),
  });
});

test('#readPNGRows reads a box whose rows span the pieces it inflates', async () => {
  const pair = await encodePNG({ width: 2, height: 1, rows: buildRedRows(2, 1) });

  const png = await new Bun.Image(pair)
    .resize(1100, 700, { fit: 'fill', filter: 'nearest' })
    .png({ compressionLevel: 0 })
    .bytes();

  const read = await readPNGRows(png, () => ({ left: 549, top: 0, width: 2, height: 700 }));

  const row = [0, 0, 0, 0, 255, 1, 0, 0, 255];

  expect(read.rows).toStrictEqual(Uint8Array.from(Array.from({ length: 700 }, () => row).flat()));
});

test('#readPNGRows refuses a PNG whose rows are filtered', async () => {
  const rows = buildRedRows(2, 2);

  rows[9] = 2;

  const png = await encodePNG({ width: 2, height: 2, rows });

  await expect(
    readPNGRows(png, () => ({ left: 0, top: 0, width: 2, height: 2 })),
  ).rejects.toThrowWithMessage(Error, /filtered/u);
});

test('#readPNGRows refuses a PNG that ends before the box does', async () => {
  const png = await encodePNG({ width: 2, height: 3, rows: buildRedRows(2, 1) });

  await expect(
    readPNGRows(png, () => ({ left: 0, top: 0, width: 2, height: 3 })),
  ).rejects.toThrowWithMessage(Error, /last row/u);
});
