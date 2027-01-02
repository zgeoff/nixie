import { expect, mock, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { SearchField } from './search-field.tsx';
import { SearchToolbar } from './search-toolbar.tsx';

test('it clears the filters on a press, and goes back to the search once the button is gone', async () => {
  const user = userEvent.setup();
  const handleClear = mock(() => {});
  const search = <SearchField label="Find a bed" onSearch={() => {}} words="" />;
  const rendered = render(<SearchToolbar onClear={handleClear} search={search} />);

  await user.click(rendered.getByRole('button', { name: 'Clear filters' }));

  rendered.rerender(<SearchToolbar search={search} />);

  expect({
    button: rendered.queryByRole('button', { name: 'Clear filters' }),
    clears: handleClear.mock.calls.length,
    focused: document.activeElement,
  }).toStrictEqual({ button: null, clears: 1, focused: rendered.getByRole('searchbox') });
});

test('it puts a status in the place of the filters, which then take no press', () => {
  const handleClear = mock(() => {});

  const rendered = render(
    <SearchToolbar
      onClear={handleClear}
      search={<SearchField label="Find a bed" onSearch={() => {}} words="fern" />}
      status="Searching every bed"
    >
      <button type="button">Herbs</button>
    </SearchToolbar>,
  );

  expect({
    filter: rendered.queryByRole('button', { name: 'Herbs' }),
    isInert: rendered.getByText('Herbs').closest('[inert]') !== null,
    status: rendered.getByRole('status').textContent,
  }).toStrictEqual({ filter: null, isInert: true, status: 'Searching every bed' });
});
