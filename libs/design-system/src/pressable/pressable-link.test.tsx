import { expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { PressableLink } from './pressable-link.tsx';

test('it is a link with the words of its label', () => {
  const page = render(
    <PressableLink arrow href="/beds" kind="plain" label="Garden beds" size="small" />,
  );

  expect(page.getByRole('link', { name: 'Garden beds' })).toHaveAttribute('href', '/beds');
});

test('it takes a longer name, which says which row it belongs to', () => {
  const page = render(
    <PressableLink
      aria-label="Instructions for Reed"
      href="/beds"
      kind="plain"
      label="Instructions"
      size="small"
    />,
  );

  expect(page.getByRole('link', { name: 'Instructions for Reed' })).toHaveTextContent(
    'Instructions',
  );
});

test('it names a round link that shows its icon alone', () => {
  const page = render(
    <PressableLink
      href="/beds/new"
      icon="add"
      kind="sky"
      label="New bed"
      shape="round"
      size="medium"
    />,
  );

  const link = page.getByRole('link', { name: 'New bed' });

  expect(link).toHaveTextContent(/^$/u);
});
