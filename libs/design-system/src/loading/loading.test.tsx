import { expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { Loading } from './loading.tsx';

test('it says what it waits for, politely', () => {
  const rendered = render(<Loading>Loading the beds…</Loading>);

  expect(rendered.getByRole('status')).toHaveTextContent('Loading the beds…');
});
