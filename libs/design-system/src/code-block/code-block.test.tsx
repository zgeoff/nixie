import { expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { CodeBlock } from './code-block.tsx';

test('it takes the focus by its name, so the arrow keys can scroll it', async () => {
  const user = userEvent.setup();
  const rendered = render(<CodeBlock label="Watering plan">bed.water()</CodeBlock>);

  await user.tab();

  expect(rendered.getByRole('region', { name: 'Watering plan' })).toHaveFocus();
});
