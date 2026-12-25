import { expect, onTestFinished, test } from 'bun:test';
import { startScreenViewer } from './start-screen-viewer.ts';

function setupTest() {
  const canvas = document.createElement('canvas');
  const sent: number[][] = [];
  const broken = { count: 0 };

  const viewer = startScreenViewer(canvas, {
    send: (bytes) => {
      sent.push([...bytes]);
    },
    onShown: () => {},
    onCopy: () => {},
    onBroken: () => {
      broken.count += 1;
    },
  });

  onTestFinished(viewer.stop);

  const press = (kind: 'keydown' | 'keyup', init: KeyboardEventInit) =>
    canvas.dispatchEvent(new KeyboardEvent(kind, init));

  return { viewer, sent, broken, press };
}

test('it types a paste with Control up, and lifts Control once you let go of it', () => {
  const ctx = setupTest();

  ctx.viewer.setInput(true);
  ctx.press('keydown', { key: 'Control', code: 'ControlLeft' });
  ctx.press('keydown', { key: 'v', code: 'KeyV', ctrlKey: true });
  ctx.viewer.paste('hi');
  ctx.press('keyup', { key: 'Control', code: 'ControlLeft' });

  const control = [0, 0, 0, 0, 255, 227];

  expect(ctx.sent).toStrictEqual([
    [4, 1, ...control],
    [4, 0, ...control],
    [4, 1, 0, 0, 0, 0, 0, 104],
    [4, 0, 0, 0, 0, 0, 0, 104],
    [4, 1, 0, 0, 0, 0, 0, 105],
    [4, 0, 0, 0, 0, 0, 0, 105],
    [4, 1, ...control],
    [4, 0, ...control],
  ]);
});

test('it says once that a screen asks for a password, and reads no more', () => {
  const ctx = setupTest();

  const version = new TextEncoder().encode('RFB 003.008\n');

  ctx.viewer.receive(new Uint8Array([...version, 1, 2]));
  ctx.viewer.receive(version);

  expect({ broken: ctx.broken.count, sent: ctx.sent }).toStrictEqual({ broken: 1, sent: [] });
});
