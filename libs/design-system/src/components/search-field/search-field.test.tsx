import { expect, mock, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { SearchField } from './search-field.tsx';

test('it calls its handler with the text as the user types', async () => {
  const user = userEvent.setup();
  const handleSearch = mock<(text: string) => void>();
  const rendered = render(<SearchField label="Search the shelves" onSearch={handleSearch} />);

  await user.type(rendered.getByRole('searchbox', { name: 'Search the shelves' }), 'fern');

  expect(handleSearch).toHaveBeenLastCalledWith('fern');
});

test('it clears on Escape', async () => {
  const user = userEvent.setup();
  const handleSearch = mock<(text: string) => void>();
  const rendered = render(<SearchField label="Search the shelves" onSearch={handleSearch} />);
  const field = rendered.getByRole('searchbox', { name: 'Search the shelves' });

  await user.type(field, 'fern{Escape}');

  expect([handleSearch.mock.lastCall, field.getAttribute('value')]).toStrictEqual([[''], '']);
});

test("it also calls the caller's own key handler", async () => {
  const user = userEvent.setup();
  const handleKeyDown = mock(() => {});

  const rendered = render(
    <SearchField label="Search the shelves" onKeyDown={handleKeyDown} onSearch={mock(() => {})} />,
  );

  await user.type(rendered.getByRole('searchbox', { name: 'Search the shelves' }), 'f');

  expect(handleKeyDown).toHaveBeenCalledTimes(1);
});
