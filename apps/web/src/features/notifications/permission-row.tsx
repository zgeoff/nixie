import type { ReactNode } from 'react';
import { useId } from 'react';
import { css } from '../../styled-system/css';
import { pageStyles } from '../../system/shell/page-styles.ts';

const row = css({
  display: 'grid',
  gridTemplateColumns: '1fr auto',
  alignItems: 'center',
  columnGap: '4',
  rowGap: '2',
  paddingBlock: '4',
  borderBottomWidth: '1px',
});

const toggle = css({
  display: 'flex',
  alignItems: 'center',
  cursor: 'pointer',
  minHeight: '12',
  _disabled: { cursor: 'default', opacity: '0.6' },
  '& span': {
    backgroundColor: 'borderStrong',
    borderRadius: 'full',
    padding: '1',
    width: '12',
  },
  '& span::before': {
    content: '""',
    display: 'block',
    backgroundColor: 'white',
    borderRadius: 'full',
    width: '5',
    height: '5',
  },
  '&[aria-checked=true] span': { backgroundColor: 'link' },
  '&[aria-checked=true] span::before': { marginInlineStart: 'auto', backgroundColor: 'canvas' },
});

interface PermissionRowProps {
  readonly name: string;
  readonly description: string;
  readonly isUnknown?: boolean;
  readonly isOn: boolean;
  readonly isDisabled: boolean;
  readonly onChange: () => void;
  readonly children: ReactNode;
}

export function PermissionRow(props: PermissionRowProps): ReactNode {
  const id = useId();

  return (
    <section className={row}>
      <div>
        <h2 className={pageStyles.subheading}>{props.name}</h2>
        <p className={pageStyles.muted} id={id}>
          {props.description}
        </p>
      </div>
      {props.isUnknown === true ? (
        <button
          type="button"
          className={pageStyles.button}
          onClick={props.onChange}
          aria-describedby={id}
        >
          Ask
        </button>
      ) : (
        <button
          type="button"
          role="switch"
          className={toggle}
          aria-checked={props.isOn}
          aria-label={props.name}
          aria-describedby={id}
          disabled={props.isDisabled}
          onClick={props.onChange}
        >
          <span />
        </button>
      )}
      <div
        aria-live="polite"
        className={css({ gridColumn: '1 / -1', fontSize: 'sm', _empty: { display: 'none' } })}
      >
        {props.children}
      </div>
    </section>
  );
}
