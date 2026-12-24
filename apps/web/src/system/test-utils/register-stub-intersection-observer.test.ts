import { expect, mock, test } from 'bun:test';
import { registerStubIntersectionObserver } from './register-stub-intersection-observer.ts';

test('it calls back an observer when the test moves an element it watches into view', () => {
  const stub = registerStubIntersectionObserver();
  const callback = mock<IntersectionObserverCallback>();
  const target = document.createElement('div');

  const observer = new IntersectionObserver(callback);

  observer.observe(target);
  stub.setIntersecting(target, true);

  expect(callback).toHaveBeenCalledExactlyOnceWith(
    [expect.objectContaining({ target, isIntersecting: true })],
    observer,
  );
});

test('it leaves an observer alone when the test moves an element it does not watch', () => {
  const stub = registerStubIntersectionObserver();
  const callback = mock<IntersectionObserverCallback>();

  const observer = new IntersectionObserver(callback);

  observer.observe(document.createElement('div'));
  stub.setIntersecting(document.createElement('div'), true);

  expect(callback).not.toHaveBeenCalled();
});

test('it stops calling back once the observer disconnects', () => {
  const stub = registerStubIntersectionObserver();
  const callback = mock<IntersectionObserverCallback>();
  const target = document.createElement('div');

  const observer = new IntersectionObserver(callback);

  observer.observe(target);
  observer.disconnect();
  stub.setIntersecting(target, true);

  expect(callback).not.toHaveBeenCalled();
});

test('it calls back with the share of the element that the test gives', () => {
  const stub = registerStubIntersectionObserver();
  const callback = mock<IntersectionObserverCallback>();
  const target = document.createElement('div');

  const observer = new IntersectionObserver(callback);

  observer.observe(target);
  stub.setIntersecting(target, true, 0);

  expect(callback).toHaveBeenCalledExactlyOnceWith(
    [expect.objectContaining({ target, isIntersecting: true, intersectionRatio: 0 })],
    observer,
  );
});
