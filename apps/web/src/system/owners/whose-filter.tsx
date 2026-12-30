import type { ReactNode } from 'react';
import { pageStyles } from '../shell/page-styles.ts';
import { useItemOwners } from './use-item-owners.ts';

export interface WhoseFilterProps {
  // an agent's ID, system, or left out for every agent
  readonly whose: string | undefined;
  readonly onChange: (whose: string | undefined) => void;
}

// Whose items a page lists. With one agent there is nothing to pick.
export function WhoseFilter(props: WhoseFilterProps): ReactNode {
  const owners = useItemOwners();

  if (!owners.isShown && props.whose === undefined) {
    return null;
  }

  return (
    <label className={pageStyles.check}>
      Whose
      <select
        onChange={(event) => {
          const picked = event.target.value;
          const whose = picked === '' ? undefined : picked;

          props.onChange(whose);
        }}
        value={props.whose ?? ''}
      >
        <option value="">Every agent</option>
        {owners.options.map((option) => (
          <option key={option.agentID} value={option.agentID}>
            {option.label}
          </option>
        ))}
        <option value="system">System</option>
      </select>
    </label>
  );
}
