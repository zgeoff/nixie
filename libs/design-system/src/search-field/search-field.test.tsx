import { expect, mock, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { SearchField } from './search-field.tsx';

function setupTest(words: string) {
  const handlers = {
    onKeyDown: mock(() => {}),
    onSearch: mock<(text: string) => void>(),
  };

  const rendered = render(<SearchField label="Search the beds" words={words} {...handlers} />);

  return {
    field: rendered.getByRole('searchbox', { name: 'Search the beds' }),
    handlers,
    rendered,
    user: userEvent.setup(),
  };
}

test('it calls its handler with the text as the user types', async () => {
  const ctx = setupTest('fer');

  await ctx.user.type(ctx.field, 'n');

  expect(ctx.handlers.onSearch.mock.calls).toStrictEqual([['fern']]);
});

test('it clears on Escape', async () => {
  const ctx = setupTest('fern');

  await ctx.user.type(ctx.field, '{Escape}');

  expect(ctx.handlers.onSearch.mock.calls).toStrictEqual([['']]);
});

test('it clears from its button and goes back to the field', async () => {
  const ctx = setupTest('fern');

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Clear the search' }));

  expect([ctx.handlers.onSearch.mock.calls, document.activeElement]).toStrictEqual([
    [['']],
    ctx.field,
  ]);
});

test('it has no button to clear an empty field', () => {
  const ctx = setupTest('');

  expect(ctx.rendered.queryByRole('button')).toBeNull();
});

test("it also calls the caller's own key handler", async () => {
  const ctx = setupTest('');

  await ctx.user.type(ctx.field, 'f');

  expect(ctx.handlers.onKeyDown).toHaveBeenCalledTimes(1);
});

test('it submits a search when you press the labelled magnifier', async () => {
  const user = userEvent.setup();
  const submit = mock(() => {});

  const rendered = render(
    <form
      onSubmit={(event) => {
        event.preventDefault();

        submit();
      }}
    >
      <SearchField label="Find a trail" submitLabel="Search" words="creek" onSearch={() => {}} />
    </form>,
  );

  await user.click(rendered.getByRole('button', { name: 'Search' }));

  expect(submit).toHaveBeenCalledTimes(1);
});

test('it leaves Escape to the dialog when there is no search to clear', () => {
  const ctx = setupTest('');

  const escape = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Escape' });

  ctx.field.dispatchEvent(escape);

  expect(escape.defaultPrevented).toBe(false);
  expect(ctx.handlers.onSearch).not.toHaveBeenCalled();
});

test.each(['Search', 'Clear the search'])(
  'it keeps the focus on the %s button when the field turns off',
  async (name) => {
    const user = userEvent.setup();
    const field = { label: 'Search the beds', onSearch: () => {}, submitLabel: 'Search' };
    const page = render(<SearchField {...field} words="fern" />);
    const button = page.getByRole('button', { name });

    button.focus();
    page.rerender(<SearchField {...field} disabled words="fern" />);

    await user.keyboard('{Enter}');

    expect(button).toHaveFocus();
    expect(button).toHaveAttribute('aria-disabled', 'true');
  },
);
