import { expect, test } from 'bun:test';
import { buildStubPage } from './build-stub-page.ts';

test('it tells a subscriber of each hide and show until it unsubscribes', () => {
  const page = buildStubPage();
  const seen: boolean[] = [];

  const stop = page.view.subscribe((isShown) => {
    seen.push(isShown);
  });

  page.hide();
  page.show();

  stop();

  page.hide();

  expect({ seen, isShown: page.view.isShown() }).toStrictEqual({
    seen: [false, true],
    isShown: false,
  });
});
