import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { describePressError } from '../errors/describe-press-error.ts';
import { pageStyles } from '../shell/page-styles.ts';

export interface SystemSwitchProps {
  readonly isSystem: boolean;

  // while the page may show an older item
  readonly isDisabled: boolean;
  readonly change: (isSystem: boolean) => Promise<unknown>;
}

// Marks an item system, so every agent sees it, or makes it agent level again.
export function SystemSwitch(props: SystemSwitchProps): ReactNode {
  const mark = useMutation({ mutationFn: props.change });

  return (
    <div>
      <label className={pageStyles.check}>
        <input
          checked={props.isSystem}
          disabled={props.isDisabled || mark.isPending}
          onChange={(event) => {
            mark.mutate(event.target.checked);
          }}
          type="checkbox"
        />
        System
      </label>
      {mark.isError ? (
        <p role="alert">{describePressError('The mark did not change.', mark.error)}</p>
      ) : null}
    </div>
  );
}
