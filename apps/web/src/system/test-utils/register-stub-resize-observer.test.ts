import { expect, mock, test } from 'bun:test';
import { registerStubResizeObserver } from './register-stub-resize-observer.ts';

test('it tells an observer of each target it watches, and of no other', () => {
  const resizes = registerStubResizeObserver();
  const onResize = mock<ResizeObserverCallback>();
  const watched = document.createElement('div');

  new ResizeObserver(onResize).observe(watched);

  resizes.resize(watched);
  resizes.resize(document.createElement('div'));

  expect(onResize).toHaveBeenCalledTimes(1);
});

test('it tells an observer nothing once it disconnects', () => {
  const resizes = registerStubResizeObserver();
  const onResize = mock<ResizeObserverCallback>();
  const watched = document.createElement('div');

  const observer = new ResizeObserver(onResize);

  observer.observe(watched);
  observer.disconnect();
  resizes.resize(watched);

  expect(onResize).not.toHaveBeenCalled();
});
