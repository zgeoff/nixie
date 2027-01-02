import { expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { Dot } from './dot.tsx';

test('it is hidden from a screen reader, which reads the words beside it', () => {
  const rendered = render(
    <p>
      <Dot tone="pink" />
      Needs you
    </p>,
  );

  expect(rendered.getByText('Needs you').firstElementChild).toHaveAttribute('aria-hidden', 'true');
});
