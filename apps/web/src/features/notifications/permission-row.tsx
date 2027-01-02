import { Pressable, SettingRow, Switch } from '@heynixie/design-system';
import type { ReactNode } from 'react';

interface PermissionRowProps {
  readonly name: string;
  readonly description: string;

  // how to change what this page can't, such as a block in the browser's own settings
  readonly help: string | null;
  readonly icon: ReactNode;
  readonly status: string;
  readonly isUnknown?: boolean;
  readonly isOn: boolean;
  readonly isDisabled: boolean;
  readonly onChange: () => void;

  // what went wrong
  readonly children?: ReactNode;
}

export function PermissionRow(props: PermissionRowProps): ReactNode {
  return (
    <SettingRow
      control={(ids) =>
        props.isUnknown === true ? (
          <Pressable
            kind="sky"
            size="small"
            label="Ask"
            onClick={props.onChange}
            aria-describedby={`${ids.labelledBy} ${ids.describedBy ?? ''}`}
          />
        ) : (
          <Switch
            aria-describedby={ids.describedBy}
            disabled={props.isDisabled}
            isOn={props.isOn}
            label={props.name}
            onChange={props.onChange}
          />
        )
      }
      hint={
        <>
          <p>{props.description}</p>
          <div aria-live="polite">{props.help === null ? null : <p>{props.help}</p>}</div>
        </>
      }
      icon={props.icon}
      label={props.name}
      status={<span aria-live="polite">{props.status}</span>}
    >
      {props.children}
    </SettingRow>
  );
}
