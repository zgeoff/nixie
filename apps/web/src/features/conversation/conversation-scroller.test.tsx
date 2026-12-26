import { expect, mock, test } from 'bun:test';
import { fireEvent, render } from '@testing-library/react';
import { registerStubResizeObserver } from '../../system/test-utils/register-stub-resize-observer.ts';
import type { ConversationScrollerProps } from './conversation-scroller.tsx';
import { ConversationScroller } from './conversation-scroller.tsx';

// A view of 400 pixels on a list of 1000. The unit tests' DOM lays nothing out, so the sizes are set.
function setupTest() {
  const resizes = registerStubResizeObserver();
  const onEarlierWanted = mock<(isWanted: boolean) => void>();
  const sizes = { clientHeight: 400, scrollHeight: 1000 };

  const build = (props: Partial<ConversationScrollerProps>) => (
    <ConversationScroller
      arrivals={1}
      onEarlierWanted={onEarlierWanted}
      sends={0}
      startKey="msg-50"
      {...props}
    >
      <ol />
    </ConversationScroller>
  );

  const rendered = render(build({}));
  const view = rendered.getByRole('list').parentElement ?? document.body;

  Object.defineProperties(view, {
    clientHeight: { get: () => sizes.clientHeight },
    scrollHeight: { get: () => sizes.scrollHeight },
  });

  return {
    view,
    onEarlierWanted,
    scrollTo: (top: number) => {
      view.scrollTop = top;

      fireEvent.scroll(view);
    },

    // Shows the page again after its list grew to this height.
    grow: (scrollHeight: number, props: Partial<ConversationScrollerProps>) => {
      sizes.scrollHeight = scrollHeight;

      rendered.rerender(build(props));
    },
    shrinkView: (clientHeight: number) => {
      sizes.clientHeight = clientHeight;

      resizes.resize(view);
    },
  };
}

test('it follows a new message while you are close to the end', () => {
  const ctx = setupTest();

  ctx.scrollTo(560);
  ctx.grow(1200, { arrivals: 2 });

  expect(ctx.view.scrollTop).toBe(1200);
});

test('it stays where you read when a new message arrives', () => {
  const ctx = setupTest();

  ctx.scrollTo(300);
  ctx.grow(1200, { arrivals: 2 });

  expect(ctx.view.scrollTop).toBe(300);
});

test('it goes to the end when you send a message from further up', () => {
  const ctx = setupTest();

  ctx.scrollTo(300);
  ctx.grow(1200, { arrivals: 2, sends: 1 });

  expect(ctx.view.scrollTop).toBe(1200);
});

test('it keeps the end in view when the keyboard of a phone takes half the screen', () => {
  const ctx = setupTest();

  ctx.scrollTo(600);
  ctx.shrinkView(200);

  expect(ctx.view.scrollTop).toBe(1000);
});

test('it stays where you read when the keyboard of a phone opens', () => {
  const ctx = setupTest();

  ctx.scrollTo(300);
  ctx.shrinkView(200);

  expect(ctx.view.scrollTop).toBe(300);
});

test('it keeps the message you read in place when older ones load above it', () => {
  const ctx = setupTest();

  ctx.scrollTo(100);
  ctx.grow(1700, { arrivals: 2, startKey: 'msg-1' });

  expect(ctx.view.scrollTop).toBe(800);
});

test('it asks for older messages near the top alone', () => {
  const ctx = setupTest();

  ctx.scrollTo(100);
  ctx.scrollTo(500);

  expect(ctx.onEarlierWanted.mock.calls.slice(-2)).toStrictEqual([[true], [false]]);
});
