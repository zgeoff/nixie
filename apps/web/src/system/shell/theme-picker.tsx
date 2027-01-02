import { Select } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import type { ThemeChoice } from '../theme/use-theme-choice.ts';
import { useThemeChoice } from '../theme/use-theme-choice.ts';

export function ThemePicker(): ReactNode {
  const theme = useThemeChoice();

  return (
    <Select
      label="Theme"
      labelPlacement="side"
      onChange={(event) => {
        theme.setChoice(toThemeChoice(event.target.value));
      }}
      value={theme.choice}
    >
      <option value="system">System</option>
      <option value="light">Light</option>
      <option value="dark">Dark</option>
    </Select>
  );
}

function toThemeChoice(value: string): ThemeChoice {
  return value === 'dark' || value === 'light' ? value : 'system';
}
