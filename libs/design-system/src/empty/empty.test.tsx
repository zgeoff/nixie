import { expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { Empty } from './empty.tsx';

test('it announces a search that found nothing', () => {
  const rendered = render(<Empty isSearch>No beds match.</Empty>);

  expect(rendered.getByRole('status')).toHaveTextContent('No beds match.');
});

test('it stays quiet about a list that starts empty', () => {
  const rendered = render(<Empty title="No beds yet">Add one.</Empty>);

  expect(rendered.queryByRole('status')).toBeNull();
});
