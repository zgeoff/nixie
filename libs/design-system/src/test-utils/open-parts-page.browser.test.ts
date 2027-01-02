import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { openPartsPage } from './open-parts-page.ts';

test('it lays every control out for a finger at 320 wide, with no sideways scroll or stripe', async () => {
  const view = await openPartsPage({ width: 320, height: 640 });

  const found: unknown = await view.evaluate(`(() => {
    const readHeight = (control) => {
      const reach = getComputedStyle(control, '::before');
      const extra = reach.content === '""' && reach.position === 'absolute' ? -2 * parseFloat(reach.top) : 0;
      return control.getBoundingClientRect().height + extra;
    };
    const controls = [...document.querySelectorAll('button, section > div > a, label:has(input), input:not([type=checkbox]), select, textarea')];
    const readWidth = (element, side) => parseFloat(getComputedStyle(element)[side]);
    return {
      isTouch: matchMedia('(pointer: coarse)').matches,
      hasControls: controls.length > 50,
      small: controls.filter((control) => readHeight(control) < 44).map((control) => control.textContent || control.ariaLabel),
      sideways: document.documentElement.scrollWidth > innerWidth,
      striped: [...document.querySelectorAll('main *')].filter((element) => readWidth(element, 'borderLeftWidth') > 1 && readWidth(element, 'borderRightWidth') === 0).length,
    };
  })()`);

  expect(found).toStrictEqual({
    isTouch: true,
    hasControls: true,
    small: [],
    sideways: false,
    striped: 0,
  });
});

test('it closes an open list on Escape and keeps the form round it', async () => {
  const view = await openPartsPage({ width: 320, height: 640 });

  await view.evaluate(
    "[...document.querySelectorAll('button')].find((button) => button.textContent === 'Add a bed').click()",
  );

  await waitFor(async () => {
    const isSo: unknown = await view.evaluate("document.querySelector('dialog[open]') !== null");

    expect(isSo).toBe(true);
  });

  await view.evaluate("document.querySelector('dialog select').focus()");
  await view.press('Space');

  await waitFor(async () => {
    const isSo: unknown = await view.evaluate("document.querySelector('select:open') !== null");

    expect(isSo).toBe(true);
  });

  await view.press('Escape');

  await waitFor(async () => {
    const isSo: unknown = await view.evaluate("document.querySelector('select:open') === null");

    expect(isSo).toBe(true);
  });

  const isSo: unknown = await view.evaluate("document.querySelector('dialog[open]') !== null");

  expect(isSo).toBe(true);
});

test('it keeps the buttons of a long form in view while its fields scroll', async () => {
  const view = await openPartsPage({ width: 320, height: 420 });

  await view.evaluate(
    "[...document.querySelectorAll('button')].find((button) => button.textContent === 'Add a bed').click()",
  );

  await waitFor(async () => {
    const isSo: unknown = await view.evaluate("document.querySelector('dialog[open]') !== null");

    expect(isSo).toBe(true);
  });

  const found: unknown = await view.evaluate(`(() => {
    const submit = document.querySelector('dialog button[type=submit]').getBoundingClientRect();
    const last = document.querySelector('dialog input[type=checkbox]');
    const isLastBelow = last.getBoundingClientRect().top > submit.top;
    last.scrollIntoView();
    const after = document.querySelector('dialog button[type=submit]').getBoundingClientRect();
    return {
      isLastBelow,
      isLastReached: last.getBoundingClientRect().bottom < after.top,
      isInView: submit.top > 0 && submit.bottom < innerHeight,
      hasMoved: after.top !== submit.top,
    };
  })()`);

  expect(found).toStrictEqual({
    isLastBelow: true,
    isLastReached: true,
    isInView: true,
    hasMoved: false,
  });
});
