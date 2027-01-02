import type { ReactNode } from 'react';
import { useId } from 'react';
import { css } from '../../styled-system/css';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';

const row = css({
  display: 'grid',
  gridTemplateColumns: 'auto minmax(0,1fr) auto',
  alignItems: 'center',
  columnGap: { base: '2', sm: '3' },
  rowGap: '2',
  paddingBlock: '4',
  '& + section': { borderTopWidth: '1px', borderColor: 'border.hairline' },
});

interface PermissionRowProps {
  readonly name: string;
  readonly description: string;
  readonly icon: ReactNode;
  readonly status: string;
  readonly isUnknown?: boolean;
  readonly isOn: boolean;
  readonly isDisabled: boolean;
  readonly onChange: () => void;
  readonly children: ReactNode;
}

export function PermissionRow(props: PermissionRowProps): ReactNode {
  const id = useId();
  const help = useId();
  const status = useId();
  const describedBy = `${status} ${id} ${help}`;

  return (
    <section className={row}>
      <span
        aria-hidden="true"
        data-active={props.isOn}
        className={css({
          display: 'grid',
          placeItems: 'center',
          width: { base: '9', sm: '11' },
          height: { base: '9', sm: '11' },
          backgroundColor: 'bg.slip',
          borderRadius: 'panelField',
          borderColor: 'border.block',
          borderWidth: 'block',
          '&[data-active=true]': {
            backgroundColor: 'bright.sky',
            color: 'text.onBright',
            transform: 'rotate(-6deg)',
          },
        })}
      >
        {props.icon}
      </span>
      <div>
        <h2 className={pageStyles.subheading}>{props.name}</h2>
        <p id={status} aria-live="polite" className={css({ textStyle: 'noteStrong' })}>
          {props.status}
        </p>
      </div>
      {props.isUnknown === true ? (
        <Pressable
          kind="sky"
          size="small"
          label="Ask"
          onClick={props.onChange}
          aria-describedby={describedBy}
        />
      ) : (
        <button
          type="button"
          role="switch"
          className={pageStyles.toggle}
          aria-checked={props.isOn}
          aria-label={props.name}
          aria-describedby={describedBy}
          disabled={props.isDisabled}
          onClick={props.onChange}
        >
          <span />
        </button>
      )}
      <p
        id={id}
        className={css({
          gridColumn: { base: '1 / -1', sm: '2 / -1' },
          textStyle: 'note',
          color: 'text.muted',
        })}
      >
        {props.description}
      </p>
      <div
        id={help}
        aria-live="polite"
        className={css({
          gridColumn: { base: '1 / -1', sm: '2 / -1' },
          textStyle: 'note',
          _empty: { display: 'none' },
          '& button': { marginBlockStart: '2', display: 'block' },
        })}
      >
        {props.children}
      </div>
    </section>
  );
}
