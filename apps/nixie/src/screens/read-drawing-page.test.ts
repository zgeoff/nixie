import { expect, test } from 'bun:test';
import { readDrawingPage } from './read-drawing-page.ts';

function setupTest() {
  const files = new Map<string, string>([['/web/drawing/drawing.js', 'draw()']]);

  return {
    files,
    readText: (path: string) => {
      const text = files.get(path);

      return text === undefined ? Promise.reject(new Error('ENOENT')) : Promise.resolve(text);
    },
  };
}

test('it reads the script and the styles from the build of the web client', async () => {
  const ctx = setupTest();

  ctx.files.set('/web/drawing/drawing.css', 'p {}');

  const page = await readDrawingPage(ctx.readText, '/web');

  expect(page).toStrictEqual({ script: 'draw()', styles: 'p {}' });
});

test.each([
  ['a build without the page', '/web'],
  ['a nixie with no web client', null],
])('it gives none for %s', async (_what, webDir) => {
  const ctx = setupTest();

  const page = await readDrawingPage(ctx.readText, webDir);

  expect(page).toBe(null);
});
