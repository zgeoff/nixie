import { expect, mock, test } from 'bun:test';
import { fireEvent, render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { registerStubResizeObserver } from '../../system/test-utils/register-stub-resize-observer.ts';
import type { ConversationScrollerProps } from './conversation-scroller.tsx';
import { ConversationScroller } from './conversation-scroller.tsx';

interface Layout {
  readonly viewHeight: number;
  readonly listHeight: number;
  readonly messageTop: number;
  readonly readingTop?: number;
}

function setupTest() {
  const resizes = registerStubResizeObserver();
  const onEarlierWanted = mock<(isWanted: boolean) => void>();
  let layout: Layout = { viewHeight: 0, listHeight: 0, messageTop: 0 };

  const build = (props: Partial<ConversationScrollerProps>) => (
    <ConversationScroller arrivals={1} onEarlierWanted={onEarlierWanted} sends={0} {...props}>
      <ol>
        <li id="message-msg-50" />
        <li id="message-msg-51" />
      </ol>
    </ConversationScroller>
  );

  const rendered = render(build({ startKey: 'msg-50' }));
  const view = rendered.getByRole('list').parentElement ?? document.body;

  Object.defineProperties(view, {
    clientHeight: { get: () => layout.viewHeight },
    scrollHeight: { get: () => layout.listHeight },
  });

  const [first = view, reading = view] = rendered.getAllByRole('listitem');

  first.getBoundingClientRect = () => new DOMRect(0, layout.messageTop - view.scrollTop, 300, 80);

  reading.getBoundingClientRect = () =>
    new DOMRect(0, (layout.readingTop ?? layout.messageTop + 140) - view.scrollTop, 300, 80);

  return {
    rendered,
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
    resizeList: (listHeight: number) => {
      layout = { ...layout, listHeight };

      resizes.resize(rendered.getByRole('list'));
    },
    resizeView: (next: Layout) => {
      layout = next;

      resizes.resize(view);
    },
  };
}

test('it lets you return to the latest message and follow new replies after reading earlier posts', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.scrollTo(180, { viewHeight: 400, listHeight: 1200, messageTop: 0 });
  ctx.show({ arrivals: 2 }, { viewHeight: 400, listHeight: 1500, messageTop: 0 });

  expect(ctx.view.scrollTop).toBe(180);

  await user.click(ctx.rendered.getByRole('button', { name: 'Back to latest' }));

  expect(ctx.view.scrollTop).toBe(1500);
  expect(ctx.rendered.queryByRole('button', { name: 'Back to latest' })).toBeNull();

  ctx.show({ arrivals: 3 }, { viewHeight: 400, listHeight: 1800, messageTop: 0 });

  expect(ctx.view.scrollTop).toBe(1800);
});

test('it moves the focus to the conversation when the keyboard goes back to the latest message', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.scrollTo(180, { viewHeight: 400, listHeight: 1200, messageTop: 0 });
  ctx.rendered.getByRole('button', { name: 'Back to latest' }).focus();

  await user.keyboard('{Enter}');

  expect(ctx.view.scrollTop).toBe(1200);
  expect(ctx.view).toHaveFocus();
});

test('it keeps the focus in the conversation when you scroll to the end past a focused button', () => {
  const ctx = setupTest();

  ctx.scrollTo(180, { viewHeight: 400, listHeight: 1200, messageTop: 0 });
  ctx.rendered.getByRole('button', { name: 'Back to latest' }).focus();
  ctx.scrollTo(800, { viewHeight: 400, listHeight: 1200, messageTop: 0 });

  expect(ctx.view).toHaveFocus();
});

test('it follows a new message while you are close to the end', () => {
  const ctx = setupTest();

  ctx.scrollTo(560, { viewHeight: 400, listHeight: 1000, messageTop: 0 });
  ctx.show({ arrivals: 2 }, { viewHeight: 400, listHeight: 1200, messageTop: 0 });

  expect(ctx.view.scrollTop).toBe(1200);
});

test('it follows a picture after the conversation shrinks to fit the screen', () => {
  const ctx = setupTest();

  ctx.resizeView({ viewHeight: 400, listHeight: 400, messageTop: 0 });
  ctx.scrollTo(0, { viewHeight: 400, listHeight: 700, messageTop: 0 });
  ctx.resizeList(700);

  expect(ctx.view.scrollTop).toBe(700);
});

test('it follows pictures that load before the scroll to the end arrives', () => {
  const ctx = setupTest();

  ctx.show({ arrivals: 2 }, { viewHeight: 400, listHeight: 1000, messageTop: 0 });
  ctx.scrollTo(600, { viewHeight: 400, listHeight: 1200, messageTop: 0 });
  ctx.resizeList(1200);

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

test('it follows a growing reply only while you read at the end', () => {
  const ctx = setupTest();

  ctx.scrollTo(600, { viewHeight: 400, listHeight: 1000, messageTop: 0 });
  ctx.resizeList(1200);

  expect(ctx.view.scrollTop).toBe(1200);

  ctx.scrollTo(100, { viewHeight: 400, listHeight: 1200, messageTop: 0 });
  ctx.resizeList(1400);

  expect(ctx.view.scrollTop).toBe(100);
  expect(ctx.onEarlierWanted).toHaveBeenLastCalledWith(true);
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

  ctx.show(
    { arrivals: 3, startKey: 'msg-1' },
    { viewHeight: 400, listHeight: 1770, messageTop: 700 },
  );

  expect(ctx.view.scrollTop).toBe(800);
});

test.each([100, 300])(
  'it keeps the visible message in place at scroll offset %i when an earlier row grows as history loads',
  (offset) => {
    const ctx = setupTest();

    ctx.scrollTo(offset, {
      viewHeight: 400,
      listHeight: 1000,
      messageTop: 0,
      readingTop: offset + 40,
    });

    ctx.show(
      { startKey: 'msg-1' },
      { viewHeight: 400, listHeight: 1760, messageTop: 700, readingTop: offset + 800 },
    );

    expect(ctx.view.scrollTop).toBe(offset + 760);
  },
);

test('it asks for older messages near the top alone', () => {
  const ctx = setupTest();

  ctx.scrollTo(100, { viewHeight: 400, listHeight: 1000, messageTop: 0 });
  ctx.scrollTo(500, { viewHeight: 400, listHeight: 1000, messageTop: 0 });

  expect(ctx.onEarlierWanted.mock.calls.slice(-2)).toStrictEqual([[true], [false]]);
});

test('it follows the latest message when the window narrows before the scroll to it arrives', () => {
  const ctx = setupTest();

  ctx.show({ arrivals: 2 }, { viewHeight: 590, listHeight: 1000, messageTop: 0 });
  ctx.scrollTo(410, { viewHeight: 445, listHeight: 1700, messageTop: 0 });
  ctx.resizeView({ viewHeight: 445, listHeight: 1700, messageTop: 0 });

  expect(ctx.view.scrollTop).toBe(1700);
  expect(ctx.rendered.queryByRole('button', { name: 'Back to latest' })).toBeNull();
});
