import { expect, onTestFinished, test } from 'bun:test';
import { buildMockRenderRequest, readPNGSize, startLoopbackProbe } from '@heynixie/wire/test-utils';
import { drawPicture } from './draw-picture';

test.each([
  { width: 1872, height: 1404, pixelRatio: 2 },
  { width: 1873, height: 1404, pixelRatio: 2 },
  { width: 1233, height: 1251, pixelRatio: 2.5 },
])('it draws a picture of $width by $height pixels at ratio $pixelRatio', async (row) => {
  const reply = await drawPicture(buildMockRenderRequest(row));

  const size = reply.kind === 'picture' ? readPNGSize(Buffer.from(reply.base64, 'base64')) : reply;

  expect(size).toStrictEqual({ width: row.width, height: row.height });
});

// A picture of 8000 by 6000 pixels takes up to 5 s to draw, past the unit lane's limit, so each
// row is larger than any real screen in one direction only.
test.each([
  { width: 8000, height: 600 },
  { width: 600, height: 8000 },
])('it draws a picture of $width by $height pixels, larger than any real screen', async (row) => {
  const reply = await drawPicture(buildMockRenderRequest({ ...row, pixelRatio: 2 }));

  const size = reply.kind === 'picture' ? readPNGSize(Buffer.from(reply.base64, 'base64')) : reply;

  expect(size).toStrictEqual({ width: row.width, height: row.height });
});

test('it fetches nothing for a page that asks for a URL of its own', async () => {
  const probe = startLoopbackProbe();

  onTestFinished(() => {
    probe.stop();
  });

  const script = `fetch(${JSON.stringify(probe.url)}).catch(() => {}).finally(() => { window.__nixieReady = true; });`;

  const reply = await drawPicture(buildMockRenderRequest({ script }));

  const refused = reply.kind === 'picture' ? reply.refused : null;

  expect({ hits: probe.hits, refused }).toStrictEqual({ hits: [], refused: [probe.url] });
});
