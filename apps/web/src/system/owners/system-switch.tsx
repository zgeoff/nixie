import { Switch } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { PressError } from '../act/press-error.tsx';

export interface SystemSwitchProps {
  readonly isSystem: boolean;

  // while the page may show an older item
  readonly isDisabled: boolean;
  readonly change: (isSystem: boolean) => Promise<unknown>;
}

// Marks an item system, so every agent sees it, or makes it agent level again.
export function SystemSwitch(props: SystemSwitchProps): ReactNode {
  const label = 'Share with all agents';
  const mark = useMutation({ mutationFn: props.change });

  return (
    <div>
      <label
        className={css({
          display: 'inline-flex',
          alignItems: 'center',
          gap: '2',
          textStyle: 'noteStrong',
          cursor: 'pointer',
        })}
      >
        <Switch
          label={label}
          isOn={props.isSystem}
          disabled={props.isDisabled || mark.isPending}
          onChange={(next) => {
            mark.mutate(next);
          }}
        />
        <span>{label}</span>
      </label>
      <PressError error={mark.error}>Sharing did not change.</PressError>
    </div>
  );
}
