import type { ReactNode } from 'react';
import { useId } from 'react';
import { css } from '../../styled-system/css';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';

const row = css({
  display: 'grid',
  gridTemplateColumns: 'minmax(0,1fr) auto',
  alignItems: 'center',
  columnGap: '4',
  rowGap: '2',
  paddingBlock: '4',
  borderBottomWidth: '1px',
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
        <Pressable
          kind="sky"
          size="small"
          label="Ask"
          onClick={props.onChange}
          aria-describedby={id}
        />
      ) : (
        <button
          type="button"
          role="switch"
          className={pageStyles.toggle}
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
