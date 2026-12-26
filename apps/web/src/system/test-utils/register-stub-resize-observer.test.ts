import { expect, mock, test } from 'bun:test';
import { registerStubResizeObserver } from './register-stub-resize-observer.ts';

test('it tells an observer that a target it watches changed size', () => {
  const resizes = registerStubResizeObserver();
  const onResize = mock<ResizeObserverCallback>();
  const watched = document.createElement('div');

  const first = new ResizeObserver(onResize);
  const second = new ResizeObserver(onResize);

  first.observe(watched);
  second.observe(watched);
  resizes.resize(watched);

  expect(onResize.mock.calls).toStrictEqual([
    [[], first],
    [[], second],
  ]);

  first.unobserve(watched);
  resizes.resize(watched);

  expect(onResize).toHaveBeenCalledTimes(3);
  expect(onResize).toHaveBeenLastCalledWith([], second);
});

test('it tells an observer nothing of a target it does not watch', () => {
  const resizes = registerStubResizeObserver();
  const onResize = mock<ResizeObserverCallback>();

  new ResizeObserver(onResize).observe(document.createElement('div'));

  resizes.resize(document.createElement('div'));

  expect(onResize).not.toHaveBeenCalled();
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
