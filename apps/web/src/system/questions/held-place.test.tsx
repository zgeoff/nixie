import { expect, mock, onTestFinished, spyOn, test } from 'bun:test';
import { render } from '@testing-library/react';
import { HeldPlace } from './held-place.tsx';

function setupTest() {
  // this DOM lays nothing out, so each element gets a height here, and the observer reads it at once
  const box = spyOn(HTMLElement.prototype, 'getBoundingClientRect');
  const drawn = globalThis.ResizeObserver;

  const observer = mock((onResize: ResizeObserverCallback) => {
    const stub: ResizeObserver = {
      observe: () => {
        onResize([], stub);
      },
      unobserve: () => {},
      disconnect: () => {},
    };

    return stub;
  });

  Reflect.set(globalThis, 'ResizeObserver', observer);

  onTestFinished(() => {
    box.mockRestore();
    Reflect.set(globalThis, 'ResizeObserver', drawn);
  });

  return { box };
}

test('it keeps the height of an open card after the card left, so nothing below it moves', () => {
  const ctx = setupTest();

  ctx.box.mockReturnValue(new DOMRect(0, 0, 600, 412));

  const rendered = render(<HeldPlace isLeft={false}>Water the beds</HeldPlace>);

  rendered.rerender(<HeldPlace isLeft>Water the beds</HeldPlace>);

  const line = rendered.getByText('This came back. It stands at the end of the page.');

  expect({
    height: line.parentElement?.style.height,
    card: rendered.queryByText('Water the beds'),
  }).toStrictEqual({ height: '412px', card: null });
});
