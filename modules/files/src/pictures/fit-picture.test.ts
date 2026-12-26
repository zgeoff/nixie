import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { addEXIFSegment } from '../test-utils/add-exif-segment.ts';
import { buildNoisePNG } from '../test-utils/build-noise-png.ts';
import { buildPNGHeader } from '../test-utils/build-png-header.ts';
import { buildRedRows } from '../test-utils/build-red-rows.ts';
import { buildTestGIF } from '../test-utils/build-test-gif.ts';
import { encodeTestPicture } from '../test-utils/encode-test-picture.ts';
import { encodePNG } from './encode-png.ts';
import { fitPicture } from './fit-picture.ts';
import { readPNGRows } from './read-png-rows.ts';

test('it encodes a PNG within the long edge again as a PNG of its own size', async () => {
  const bytes = await encodeTestPicture({ width: 40, height: 30 }, 'png');
  const fitted = await fitPicture(bytes, { longEdge: 1568, maxBytes: 5_000_000 });

  invariant(fitted.kind === 'picture', `the picture ended ${fitted.kind}`);

  expect(fitted).toStrictEqual({
    kind: 'picture',
    mediaType: 'image/png',
    bytes: expect.any(Uint8Array),
    width: 40,
    height: 30,
  });

  await expect(new Bun.Image(fitted.bytes).metadata()).resolves.toStrictEqual({
    width: 40,
    height: 30,
    format: 'png',
  });
});

test.each([
  { format: 'jpeg', mediaType: 'image/jpeg' },
  { format: 'webp', mediaType: 'image/png' },
] as const)('it encodes a small $format again as $mediaType', async (row) => {
  const bytes = await encodeTestPicture({ width: 40, height: 30 }, row.format);
  const fitted = await fitPicture(bytes, { longEdge: 1568, maxBytes: 5_000_000 });

  invariant(fitted.kind === 'picture', `the picture ended ${fitted.kind}`);

  expect(fitted.mediaType).toBe(row.mediaType);
});

test('it encodes a GIF again as a PNG of its first frame', async () => {
  const limits = { longEdge: 1568, maxBytes: 5_000_000 };

  const fitted = await fitPicture(
    buildTestGIF([
      [0, 1],
      [2, 3],
    ]),
    limits,
  );

  const first = await fitPicture(buildTestGIF([[0, 1]]), limits);

  invariant(fitted.kind === 'picture' && first.kind === 'picture', 'both pictures fitted');

  expect({ mediaType: fitted.mediaType, bytes: fitted.bytes }).toStrictEqual({
    mediaType: 'image/png',
    bytes: first.bytes,
  });
});

test('it turns a photo that says it was taken on its side upright', async () => {
  const jpeg = await encodeTestPicture({ width: 30, height: 20 }, 'jpeg');

  const turned = addEXIFSegment(jpeg, { orientation: 6, note: 'lat 51.5' });

  const fitted = await fitPicture(turned, { longEdge: 1568, maxBytes: 5_000_000 });

  invariant(fitted.kind === 'picture', `the picture ended ${fitted.kind}`);

  await expect(new Bun.Image(fitted.bytes).metadata()).resolves.toStrictEqual({
    width: 20,
    height: 30,
    format: 'jpeg',
  });
});

test('it drops the EXIF data of a photo, its location included', async () => {
  const jpeg = await encodeTestPicture({ width: 3000, height: 2000 }, 'jpeg');

  const tagged = addEXIFSegment(jpeg, { orientation: 1, note: 'lat 51.5 long -0.12' });

  const fitted = await fitPicture(tagged, { longEdge: 1568, maxBytes: 5_000_000 });

  invariant(fitted.kind === 'picture', `the picture ended ${fitted.kind}`);

  expect({
    hasNote: Buffer.from(fitted.bytes).includes('lat 51.5'),
    hasEXIF: Buffer.from(fitted.bytes).includes('Exif'),
  }).toStrictEqual({ hasNote: false, hasEXIF: false });
});

test('it returns a PNG whose header reads cleanly but whose pixels never arrive as unreadable', async () => {
  await expect(
    fitPicture(buildPNGHeader({ width: 100, height: 100 }), {
      longEdge: 1568,
      maxBytes: 5_000_000,
    }),
  ).resolves.toStrictEqual({ kind: 'unreadable', reason: 'ERR_IMAGE_DECODE_FAILED' });
});

test('it returns a JPEG cut off halfway as a whole JPEG', async () => {
  const bytes = await encodeTestPicture({ width: 400, height: 300 }, 'jpeg');

  const fitted = await fitPicture(bytes.subarray(0, bytes.length / 2), {
    longEdge: 1568,
    maxBytes: 5_000_000,
  });

  invariant(fitted.kind === 'picture', `the picture ended ${fitted.kind}`);

  await expect(new Bun.Image(fitted.bytes).metadata()).resolves.toStrictEqual({
    width: 400,
    height: 300,
    format: 'jpeg',
  });
});

test('it downscales a PNG past the long edge to fit it, as a PNG', async () => {
  const bytes = await encodeTestPicture({ width: 3000, height: 1500 }, 'png');
  const fitted = await fitPicture(bytes, { longEdge: 1568, maxBytes: 5_000_000 });

  invariant(fitted.kind === 'picture', `the picture ended ${fitted.kind}`);

  expect(fitted).toStrictEqual({
    kind: 'picture',
    mediaType: 'image/png',
    bytes: expect.any(Uint8Array),
    width: 1568,
    height: 784,
  });

  await expect(new Bun.Image(fitted.bytes).metadata()).resolves.toStrictEqual({
    width: 1568,
    height: 784,
    format: 'png',
  });
});

test('it downscales a JPEG past the long edge as a JPEG', async () => {
  const bytes = await encodeTestPicture({ width: 1000, height: 2000 }, 'jpeg');
  const fitted = await fitPicture(bytes, { longEdge: 500, maxBytes: 5_000_000 });

  invariant(fitted.kind === 'picture', `the picture ended ${fitted.kind}`);

  await expect(new Bun.Image(fitted.bytes).metadata()).resolves.toStrictEqual({
    width: 250,
    height: 500,
    format: 'jpeg',
  });
});

test('it returns bytes that are no picture as unreadable, with the reason', async () => {
  await expect(
    fitPicture(new TextEncoder().encode('<html>gone</html>'), {
      longEdge: 1568,
      maxBytes: 5_000_000,
    }),
  ).resolves.toStrictEqual({ kind: 'unreadable', reason: 'ERR_IMAGE_UNKNOWN_FORMAT' });
});

test('it returns a picture whose header claims more than 25 million pixels as unreadable', async () => {
  await expect(
    fitPicture(buildPNGHeader({ width: 10_000, height: 8000 }), {
      longEdge: 1568,
      maxBytes: 5_000_000,
    }),
  ).resolves.toStrictEqual({ kind: 'unreadable', reason: 'ERR_IMAGE_TOO_MANY_PIXELS' });
});

test('it returns a PNG still past the byte limit as a JPEG of the same size', async () => {
  const fitted = await fitPicture(buildNoisePNG({ width: 200, height: 200 }), {
    longEdge: 1568,
    maxBytes: 100_000,
  });

  invariant(fitted.kind === 'picture', `the picture ended ${fitted.kind}`);

  expect({ ...fitted, bytes: fitted.bytes.byteLength }).toStrictEqual({
    kind: 'picture',
    mediaType: 'image/jpeg',
    bytes: expect.toBeWithin(1, 100_001),
    width: 200,
    height: 200,
  });
});

test('it refuses a picture still past the byte limit as a JPEG as too big', async () => {
  await expect(
    fitPicture(buildNoisePNG({ width: 200, height: 200 }), { longEdge: 1568, maxBytes: 20_000 }),
  ).resolves.toStrictEqual({ kind: 'too-big', maxBytes: 20_000 });
});

test('it shows only the region, enlarged to the long edge', async () => {
  const red = [255, 0, 0, 255];
  const blue = [0, 0, 255, 255];

  const halves = await encodePNG({
    width: 4,
    height: 1,
    rows: Uint8Array.from([0, ...red, ...red, ...blue, ...blue]),
  });

  const fitted = await fitPicture(halves, {
    longEdge: 100,
    maxBytes: 5_000_000,
    region: { left: 0.5, top: 0, width: 0.5, height: 1 },
  });

  invariant(fitted.kind === 'picture', `the picture ended ${fitted.kind}`);

  const unfiltered = await new Bun.Image(fitted.bytes).png({ compressionLevel: 0 }).bytes();

  const corner = await readPNGRows(unfiltered, () => ({ left: 0, top: 0, width: 1, height: 1 }));

  expect({ size: [fitted.width, fitted.height], pixel: [...corner.rows] }).toStrictEqual({
    size: [100, 50],
    pixel: [0, ...blue],
  });
});

test.each(['jpeg', 'webp'] as const)('it cuts a part of a %s out as a PNG', async (format) => {
  const picture = await encodeTestPicture({ width: 40, height: 40 }, format);

  const fitted = await fitPicture(picture, {
    longEdge: 80,
    maxBytes: 5_000_000,
    region: { left: 0, top: 0, width: 0.5, height: 0.25 },
  });

  expect(fitted).toStrictEqual({
    kind: 'picture',
    mediaType: 'image/png',
    bytes: expect.any(Uint8Array),
    width: 80,
    height: 40,
  });
});

test('it cuts the part as the user sees a photo taken sideways', async () => {
  const jpeg = await encodeTestPicture({ width: 400, height: 200 }, 'jpeg');

  const sideways = addEXIFSegment(jpeg, { orientation: 6, note: 'a tall bed' });

  const fitted = await fitPicture(sideways, {
    longEdge: 100,
    maxBytes: 5_000_000,
    region: { left: 0, top: 0, width: 1, height: 0.25 },
  });

  expect(fitted).toMatchObject({ kind: 'picture', width: 100, height: 50 });
});

test('it returns the same bytes for the same picture and fit', async () => {
  const picture = buildNoisePNG({ width: 300, height: 200 });

  const fit = {
    longEdge: 200,
    maxBytes: 5_000_000,
    region: { left: 0.1, top: 0.1, width: 0.5, height: 0.5 },
  };

  const first = await fitPicture(picture, fit);
  const second = await fitPicture(picture, fit);

  invariant(first.kind === 'picture', `the picture ended ${first.kind}`);

  expect(second).toStrictEqual(first);
});

test('it returns a part of a picture that claims more than 25 million pixels as unreadable', async () => {
  const fitted = await fitPicture(buildPNGHeader({ width: 10_000, height: 8000 }), {
    longEdge: 1568,
    maxBytes: 5_000_000,
    region: { left: 0, top: 0, width: 0.1, height: 0.1 },
  });

  expect(fitted).toStrictEqual({ kind: 'unreadable', reason: 'ERR_IMAGE_TOO_MANY_PIXELS' });
});

test('#fitPicture keeps the detail of a part that reaches past the edge', async () => {
  // 100 columns, each its own shade of red
  const picture = await encodePNG({ width: 100, height: 1, rows: buildRedRows(100, 1) });

  const fitted = await fitPicture(picture, {
    longEdge: 10,
    maxBytes: 5_000_000,
    region: { left: 0.9, top: 0, width: 1, height: 1 },
  });

  invariant(fitted.kind === 'picture', `the picture was ${fitted.kind}`);

  const flat = await new Bun.Image(fitted.bytes).png({ compressionLevel: 0 }).bytes();

  const pixels = await readPNGRows(flat, (size) => ({
    left: 0,
    top: 0,
    width: size.width,
    height: size.height,
  }));

  const reds = pixels.rows.filter((_, index) => index % 4 === 1);

  expect([...reds]).toStrictEqual([90, 91, 92, 93, 94, 95, 96, 97, 98, 99]);
});
