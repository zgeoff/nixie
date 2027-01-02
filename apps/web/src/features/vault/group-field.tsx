import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { VaultGroup } from './types.ts';

export interface GroupFieldProps {
  readonly label: string;
  readonly groups: readonly VaultGroup[];
}

// Picks the group of a new entry. Its value is empty for the default one.
export function GroupField(props: GroupFieldProps): ReactNode {
  const defaultGroup = props.groups.find((group) => group.isDefault);

  return (
    <label className={pageStyles.field}>
      {props.label}{' '}
      <select className={pageStyles.select} name="group">
        <option value="">
          {defaultGroup === undefined || defaultGroup.name === 'default'
            ? 'The default group'
            : `Default (${defaultGroup.name})`}
        </option>
        {props.groups.map((group) => (
          <option key={group.groupID} value={group.groupID}>
            {group.name}
          </option>
        ))}
      </select>
    </label>
  );
}
