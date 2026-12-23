import { expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { Block } from './block.tsx';

test.each([
  { isOpen: true, state: 'open' },
  { isOpen: false, state: 'closed' },
])('it says it is $state', (row) => {
  const rendered = render(
    <Block isOpen={row.isOpen} label="Keeps a fern" onPress={() => {}} owner="user" />,
  );

  expect(
    rendered.queryByRole('button', { expanded: row.isOpen, name: 'Keeps a fern' }),
  ).not.toBeNull();
});
