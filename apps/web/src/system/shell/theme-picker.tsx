import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import type { ThemeChoice } from '../theme/use-theme-choice.ts';
import { useThemeChoice } from '../theme/use-theme-choice.ts';

const picker = css({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '3',
  fontWeight: 'medium',
  minWidth: '0',
});

const select = css({
  backgroundColor: 'canvas',
  borderColor: 'borderStrong',
  borderRadius: 'xl',
  minHeight: '44px',
  flex: '1',
  minWidth: '0',
  fontWeight: 'normal',
  fontFamily: 'words',
  borderWidth: '1px',
  color: 'text',
});

export function ThemePicker(): ReactNode {
  const theme = useThemeChoice();

  return (
    <label className={picker}>
      Theme{' '}
      <select
        className={select}
        onChange={(event) => {
          theme.setChoice(toThemeChoice(event.target.value));
        }}
        value={theme.choice}
      >
        <option value="system">System</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
    </label>
  );
}

function toThemeChoice(value: string): ThemeChoice {
  return value === 'dark' || value === 'light' ? value : 'system';
}
