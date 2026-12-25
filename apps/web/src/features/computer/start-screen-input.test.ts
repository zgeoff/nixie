import { expect, onTestFinished, test } from 'bun:test';
import { startScreenInput } from './start-screen-input.ts';

function setupTest() {
  const canvas = document.createElement('canvas');

  canvas.width = 1280;
  canvas.height = 800;
  canvas.getBoundingClientRect = () => new DOMRect(10, 20, 640, 400);
  canvas.setPointerCapture = () => {};

  const sent: number[][] = [];

  const input = startScreenInput(canvas, (bytes) => {
    sent.push([...bytes]);
  });

  onTestFinished(input.stop);

  const press = (kind: 'keydown' | 'keyup', init: KeyboardEventInit) =>
    canvas.dispatchEvent(new KeyboardEvent(kind, init));

  const point = (kind: string, init: PointerEventInit) =>
    canvas.dispatchEvent(new PointerEvent(kind, init));

  return { canvas, sent, input, press, point };
}

test('it sends nothing until input is on', () => {
  const ctx = setupTest();

  ctx.press('keydown', { key: 'a', code: 'KeyA' });
  ctx.point('pointerdown', { button: 0, clientX: 330, clientY: 220 });

  expect(ctx.sent).toStrictEqual([]);
});

test('it lifts a key as it was pressed, whatever Shift does between', () => {
  const ctx = setupTest();

  ctx.input.setOn(true);
  ctx.press('keydown', { key: 'A', code: 'KeyA' });
  ctx.press('keyup', { key: 'a', code: 'KeyA' });

  expect(ctx.sent).toStrictEqual([
    [4, 1, 0, 0, 0, 0, 0, 65],
    [4, 0, 0, 0, 0, 0, 0, 65],
  ]);
});

test('it lifts every key as the page loses the keyboard', () => {
  const ctx = setupTest();

  ctx.input.setOn(true);
  ctx.press('keydown', { key: 'a', code: 'KeyA' });
  ctx.canvas.dispatchEvent(new FocusEvent('blur'));

  expect(ctx.sent.at(-1)).toStrictEqual([4, 0, 0, 0, 0, 0, 0, 97]);
});

test('it leaves the chord of a paste to the paste', () => {
  const ctx = setupTest();

  ctx.input.setOn(true);
  ctx.press('keydown', { key: 'v', code: 'KeyV', ctrlKey: true });

  expect(ctx.sent).toStrictEqual([]);
});

test('it sends a click at its place on the desktop, with the button that was pressed', () => {
  const ctx = setupTest();

  ctx.input.setOn(true);
  ctx.point('pointerdown', { button: 2, clientX: 330, clientY: 220 });
  ctx.point('pointerup', { button: 2, clientX: 330, clientY: 220 });

  expect(ctx.sent).toStrictEqual([
    [5, 4, 2, 128, 1, 144],
    [5, 0, 2, 128, 1, 144],
  ]);
});

test('it keeps a drag that leaves the picture at the edge', () => {
  const ctx = setupTest();

  ctx.input.setOn(true);
  ctx.point('pointermove', { button: -1, clientX: 5000, clientY: 0 });

  expect(ctx.sent).toStrictEqual([[5, 0, 4, 255, 0, 0]]);
});

test('it repeats a held key as it was pressed', () => {
  const ctx = setupTest();

  ctx.input.setOn(true);
  ctx.press('keydown', { key: 'a', code: 'KeyA' });
  ctx.press('keydown', { key: 'A', code: 'KeyA' });

  expect(ctx.sent.map((message) => message.at(-1))).toStrictEqual([97, 97]);
});

test('it lifts the keys for a paste, and then presses them again', () => {
  const ctx = setupTest();

  ctx.input.setOn(true);
  ctx.press('keydown', { key: 'Control', code: 'ControlLeft' });

  const pressAgain = ctx.input.liftKeys();

  pressAgain();

  ctx.press('keyup', { key: 'Control', code: 'ControlLeft' });

  expect(ctx.sent.map((message) => message[1])).toStrictEqual([1, 0, 1, 0]);
});
