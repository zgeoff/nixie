import { expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { List } from '../list/list.tsx';
import { Row } from './row.tsx';

test('it names the title as a heading of the level it is given', () => {
  const rendered = render(<Row title="Herb bed" titleLevel={3} />, { wrapper: List });

  expect(rendered.getByRole('heading', { level: 3, name: 'Herb bed' })).toBeInTheDocument();
});

test('it draws no heading when it is given no level', () => {
  const rendered = render(<Row title="Herb bed" />, { wrapper: List });

  expect(rendered.queryByRole('heading')).toBeNull();
});

test('it is an item of its list, hidden when a filter hides it', () => {
  const rendered = render(
    <List aria-label="Beds">
      <Row aria-label="Herb bed" title="Herb bed" />
      <Row aria-label="Root bed" hidden title="Root bed" />
    </List>,
  );

  const items = rendered.getAllByRole('listitem').map((item) => item.getAttribute('aria-label'));

  expect(items).toStrictEqual(['Herb bed']);
});
