import { expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { TickGroup } from './tick-group.tsx';
import { TickRow } from './tick-row.tsx';

test('it names and describes the group, and marks its boxes invalid, for an error', () => {
  const page = render(
    <TickGroup error="Choose at least one day." hint="The tap opens at six." legend="Watering days">
      <TickRow isTicked={false} label="Monday" onTick={() => {}} />
    </TickGroup>,
  );

  expect(page.getByRole('group', { name: 'Watering days' })).toHaveAccessibleDescription(
    'The tap opens at six. Choose at least one day.',
  );

  expect(page.getByRole('checkbox', { name: 'Monday' })).toHaveAttribute('aria-invalid', 'true');
});
