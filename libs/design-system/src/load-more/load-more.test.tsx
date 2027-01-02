import { expect, mock, onTestFinished, test } from 'bun:test';
import { act, render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { LoadMore } from './load-more.tsx';

// The test DOM lays nothing out, so its own observer never sees anything.
function setupTest() {
  const original = globalThis.IntersectionObserver;

  const observers = new Set<(isIntersecting: boolean) => void>();

  // a mock, because `new` refuses an arrow function
  const createObserver = mock((onIntersect: (entries: { isIntersecting: boolean }[]) => void) => {
    const emit = (isIntersecting: boolean) => {
      onIntersect([{ isIntersecting }]);
    };

    return {
      disconnect: () => observers.delete(emit),
      observe: () => observers.add(emit),
    };
  });

  Reflect.set(globalThis, 'IntersectionObserver', createObserver);

  onTestFinished(() => {
    globalThis.IntersectionObserver = original;
  });

  return {
    user: userEvent.setup(),
    handleLoad: mock(() => {}),
    scrollToEnd: () => {
      act(() => {
        for (const emit of observers) {
          emit(true);
        }
      });
    },
  };
}

test('it loads the next page on a press', async () => {
  const ctx = setupTest();

  const rendered = render(
    <LoadMore isLoading={false} label="Older beds" onLoad={ctx.handleLoad} />,
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Older beds' }));

  expect(ctx.handleLoad).toHaveBeenCalledTimes(1);
});

test('it takes no press while it loads, and keeps the focus where it was', async () => {
  const ctx = setupTest();
  const rendered = render(<LoadMore isLoading label="Older beds" onLoad={ctx.handleLoad} />);
  const button = rendered.getByRole('button', { name: 'Older beds' });

  await ctx.user.click(button);

  expect({
    focused: document.activeElement,
    isOff: button.getAttribute('aria-disabled'),
    loads: ctx.handleLoad.mock.calls.length,
  }).toStrictEqual({ focused: button, isOff: 'true', loads: 0 });
});

test('it waits for a press when it is not told to load on scroll', () => {
  const ctx = setupTest();

  render(<LoadMore isLoading={false} label="Older beds" onLoad={ctx.handleLoad} />);

  ctx.scrollToEnd();

  expect(ctx.handleLoad).not.toHaveBeenCalled();
});

test('it loads once for each page it scrolls to, whatever else draws it again', () => {
  const ctx = setupTest();

  const draw = (isLoading: boolean) => (
    <LoadMore
      isLoading={isLoading}
      label="Older beds"
      loadsOnScroll
      onLoad={() => {
        ctx.handleLoad();
      }}
    />
  );

  const rendered = render(draw(false));

  ctx.scrollToEnd();
  rendered.rerender(draw(false));
  rendered.rerender(draw(true));

  const first = ctx.handleLoad.mock.calls.length;

  rendered.rerender(draw(false));

  expect({ first, second: ctx.handleLoad.mock.calls.length }).toStrictEqual({
    first: 1,
    second: 2,
  });
});

test('it waits for a press after a failure, even when it loads on scroll', async () => {
  const ctx = setupTest();

  const rendered = render(
    <LoadMore
      failure="The older beds did not load."
      isLoading={false}
      label="Older beds"
      loadsOnScroll
      onLoad={ctx.handleLoad}
    />,
  );

  ctx.scrollToEnd();

  const onScroll = ctx.handleLoad.mock.calls.length;

  await ctx.user.click(rendered.getByRole('button', { name: 'Older beds' }));

  expect({
    alert: rendered.getByRole('alert').textContent,
    onPress: ctx.handleLoad.mock.calls.length,
    onScroll,
  }).toStrictEqual({ alert: 'The older beds did not load.', onPress: 1, onScroll: 0 });
});
