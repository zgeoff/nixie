import { expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { ListHeading } from './list-heading.tsx';

test('it is a heading of level 2 when it is given none', () => {
  const rendered = render(<ListHeading detail={12} title="Beds" />);

  expect(rendered.getByRole('heading', { level: 2 })).toHaveAccessibleName('Beds');
});

test('it gives the rest of its props to the heading, so a page can move the focus there', () => {
  const rendered = render(<ListHeading id="beds" tabIndex={-1} title="Beds" />);
  const heading = rendered.getByRole('heading', { name: 'Beds' });

  heading.focus();

  expect({ focused: document.activeElement, id: heading.id }).toStrictEqual({
    focused: heading,
    id: 'beds',
  });
});
