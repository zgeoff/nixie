import { expect, mock, test } from 'bun:test';
import { fireEvent, render } from '@testing-library/react';
import { registerStubResizeObserver } from '../../system/test-utils/register-stub-resize-observer.ts';
import type { ConversationScrollerProps } from './conversation-scroller.tsx';
import { ConversationScroller } from './conversation-scroller.tsx';

interface Layout {
  readonly viewHeight: number;
  readonly listHeight: number;

  // how far message msg-50 stands from the top of the list
  readonly messageTop: number;
}

function setupTest() {
  const resizes = registerStubResizeObserver();
  const onEarlierWanted = mock<(isWanted: boolean) => void>();

  // the unit tests' DOM lays nothing out, so each test says how large the parts are
  let layout: Layout = { viewHeight: 0, listHeight: 0, messageTop: 0 };

  const build = (props: Partial<ConversationScrollerProps>) => (
    <ConversationScroller arrivals={1} onEarlierWanted={onEarlierWanted} sends={0} {...props}>
      <ol>
        <li id="message-msg-50" />
      </ol>
    </ConversationScroller>
  );

  const rendered = render(build({ startKey: 'msg-50' }));
  const view = rendered.getByRole('list').parentElement ?? document.body;

  Object.defineProperties(view, {
    clientHeight: { get: () => layout.viewHeight },
    scrollHeight: { get: () => layout.listHeight },
  });

  rendered.getByRole('listitem').getBoundingClientRect = () =>
    new DOMRect(0, layout.messageTop - view.scrollTop, 0, 0);

  return {
    view,
    onEarlierWanted,
    scrollTo: (top: number, next: Layout) => {
      layout = next;
      view.scrollTop = top;

      fireEvent.scroll(view);
    },
    show: (props: Partial<ConversationScrollerProps>, next: Layout) => {
      layout = next;

      rendered.rerender(build({ startKey: 'msg-50', ...props }));
    },
    resizeView: (next: Layout) => {
      layout = next;

      resizes.resize(view);
    },
  };
}

test('it follows a new message while you are close to the end', () => {
  const ctx = setupTest();

  ctx.scrollTo(560, { viewHeight: 400, listHeight: 1000, messageTop: 0 });
  ctx.show({ arrivals: 2 }, { viewHeight: 400, listHeight: 1200, messageTop: 0 });

  expect(ctx.view.scrollTop).toBe(1200);
});

test('it stays where you read when a new message arrives', () => {
  const ctx = setupTest();

  ctx.scrollTo(300, { viewHeight: 400, listHeight: 1000, messageTop: 0 });
  ctx.show({ arrivals: 2 }, { viewHeight: 400, listHeight: 1200, messageTop: 0 });

  expect(ctx.view.scrollTop).toBe(300);
});

test('it goes to the end when you send a message from further up', () => {
  const ctx = setupTest();

  ctx.scrollTo(300, { viewHeight: 400, listHeight: 1000, messageTop: 0 });
  ctx.show({ arrivals: 2, sends: 1 }, { viewHeight: 400, listHeight: 1200, messageTop: 0 });

  expect(ctx.view.scrollTop).toBe(1200);
});

test('it keeps the end in view when the keyboard of a phone takes half the screen', () => {
  const ctx = setupTest();

  ctx.scrollTo(600, { viewHeight: 400, listHeight: 1000, messageTop: 0 });
  ctx.resizeView({ viewHeight: 200, listHeight: 1000, messageTop: 0 });

  expect(ctx.view.scrollTop).toBe(1000);
});

test('it stays where you read when the keyboard of a phone opens', () => {
  const ctx = setupTest();

  ctx.scrollTo(300, { viewHeight: 400, listHeight: 1000, messageTop: 0 });
  ctx.resizeView({ viewHeight: 200, listHeight: 1000, messageTop: 0 });

  expect(ctx.view.scrollTop).toBe(300);
});

test('it keeps the message you read in place when a new one arrives together with older ones', () => {
  const ctx = setupTest();

  ctx.scrollTo(100, { viewHeight: 400, listHeight: 1000, messageTop: 0 });

  // older messages take 700 above, and the new one takes 70 below
  ctx.show(
    { arrivals: 3, startKey: 'msg-1' },
    { viewHeight: 400, listHeight: 1770, messageTop: 700 },
  );

  expect(ctx.view.scrollTop).toBe(800);
});

test('it asks for older messages near the top alone', () => {
  const ctx = setupTest();

  ctx.scrollTo(100, { viewHeight: 400, listHeight: 1000, messageTop: 0 });
  ctx.scrollTo(500, { viewHeight: 400, listHeight: 1000, messageTop: 0 });

  expect(ctx.onEarlierWanted.mock.calls.slice(-2)).toStrictEqual([[true], [false]]);
});
