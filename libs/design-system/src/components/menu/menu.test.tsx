import { expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { Menu } from './menu.tsx';

test('it marks the selected link alone as the current page', () => {
  const rendered = render(<Menu onSelect={() => {}} selected="memory" />);

  expect(
    rendered.getAllByRole('link', { current: 'page' }).map((link) => link.textContent),
  ).toStrictEqual(['Memory']);
});
