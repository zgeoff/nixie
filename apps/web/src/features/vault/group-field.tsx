import { Select } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import type { VaultGroup } from './types.ts';

export interface GroupFieldProps {
  readonly label: string;
  readonly groups: readonly VaultGroup[];
}

// Picks the group of a new entry. Its value is empty for the default one.
export function GroupField(props: GroupFieldProps): ReactNode {
  const defaultGroup = props.groups.find((group) => group.isDefault);

  return (
    <Select label={props.label} name="group">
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
    </Select>
  );
}
