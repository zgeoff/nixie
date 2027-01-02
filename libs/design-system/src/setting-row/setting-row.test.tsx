import { expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { SettingRow } from './setting-row.tsx';

test('it names its control by the label, and describes it by the state and the hint', () => {
  const rendered = render(
    <SettingRow
      control={(ids) => (
        <input aria-describedby={ids.describedBy} aria-labelledby={ids.labelledBy} />
      )}
      hint="Runs every tap."
      label="Water at night"
      status="Off for now"
    />,
  );

  const control = rendered.getByRole('textbox', { name: 'Water at night' });

  expect(control).toHaveAccessibleDescription('Off for now Runs every tap.');
});

test('it gives the control no description when it has no state and no hint', () => {
  const rendered = render(
    <SettingRow
      control={(ids) => (
        <input aria-describedby={ids.describedBy} aria-labelledby={ids.labelledBy} />
      )}
      label="Water at night"
    />,
  );

  expect(rendered.getByRole('textbox')).not.toHaveAttribute('aria-describedby');
});
