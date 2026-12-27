import { expect, onTestFinished, test } from 'bun:test';
import { browserPageView } from './browser-page-view.ts';

test('it counts the page as off screen from the moment you leave it until Back shows it, while the document still says visible', () => {
  const seen: boolean[] = [];

  onTestFinished(
    browserPageView.subscribe((isShown) => {
      seen.push(isShown);
    }),
  );

  globalThis.dispatchEvent(new Event('pagehide'));
  globalThis.document.dispatchEvent(new Event('visibilitychange'));
  globalThis.dispatchEvent(new Event('pageshow'));

  expect(seen).toStrictEqual([false, false, true]);
});

test('it waits for pageshow when the browser resumes a frozen page after pagehide', () => {
  const suspended: boolean[] = [];

  onTestFinished(
    browserPageView.subscribeToSuspension((value) => {
      suspended.push(value);
    }),
  );

  globalThis.dispatchEvent(new Event('pagehide'));
  globalThis.document.dispatchEvent(new Event('freeze'));
  globalThis.document.dispatchEvent(new Event('resume'));
  globalThis.dispatchEvent(new Event('pageshow'));

  expect(suspended).toStrictEqual([false, true, true, true, false]);
});
