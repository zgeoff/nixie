import { expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { FactList } from './fact-list.tsx';

test('it pairs each value with its name', () => {
  const rendered = render(
    <FactList
      facts={[
        { label: 'Bed', value: 'Herbs' },
        { label: 'Plants', value: 12 },
      ]}
    />,
  );

  const names = rendered.getAllByRole('term').map((name) => name.textContent);
  const values = rendered.getAllByRole('definition').map((value) => value.textContent);

  expect({ names, values }).toStrictEqual({ names: ['Bed', 'Plants'], values: ['Herbs', '12'] });
});
