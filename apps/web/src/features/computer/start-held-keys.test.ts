import { expect, onTestFinished, test } from 'bun:test';
import { startHeldKeys } from './start-held-keys.ts';

function setupTest() {
  const target = document.createElement('div');
  const canvas = document.createElement('canvas');

  target.append(canvas);

  // What reaches the canvas, where the viewer listens.
  const heard: string[] = [];

  for (const kind of ['keydown', 'keyup'] as const) {
    canvas.addEventListener(kind, (event) => {
      heard.push(`${kind} ${event.code}`);
    });
  }

  const heldKeys = startHeldKeys(target);

  onTestFinished(heldKeys.stop);

  return {
    target,
    heard,
    heldKeys,
    press: (kind: 'keydown' | 'keyup', init: KeyboardEventInit) =>
      canvas.dispatchEvent(new KeyboardEvent(kind, init)),
  };
}

test('it keeps the chord of a paste from the viewer', () => {
  const ctx = setupTest();

  ctx.press('keydown', { key: 'v', code: 'KeyV', metaKey: true });

  expect(ctx.heard).toStrictEqual([]);
});

test('it lifts every key that is down, and presses only the modifiers again', () => {
  const ctx = setupTest();

  ctx.press('keydown', { key: 'Control', code: 'ControlLeft' });
  ctx.press('keydown', { key: 'a', code: 'KeyA' });

  const pressAgain = ctx.heldKeys.lift();

  pressAgain();

  expect(ctx.heard.slice(2)).toStrictEqual([
    'keyup ControlLeft',
    'keyup KeyA',
    'keydown ControlLeft',
  ]);
});

test('it lifts nothing that you let go of', () => {
  const ctx = setupTest();

  ctx.press('keydown', { key: 'Shift', code: 'ShiftLeft' });
  ctx.press('keyup', { key: 'Shift', code: 'ShiftLeft' });
  ctx.heldKeys.lift();

  expect(ctx.heard.slice(2)).toStrictEqual([]);
});

test('it lifts every key as the element loses the keyboard', () => {
  const ctx = setupTest();

  ctx.press('keydown', { key: 'a', code: 'KeyA' });
  ctx.target.dispatchEvent(new FocusEvent('focusout'));

  expect(ctx.heard.slice(1)).toStrictEqual(['keyup KeyA']);
});
