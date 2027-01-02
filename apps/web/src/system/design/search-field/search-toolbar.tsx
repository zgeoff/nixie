import type { ReactNode } from 'react';
import { css } from '../../../styled-system/css';

interface SearchToolbarProps {
  readonly search: ReactNode;
  readonly children: ReactNode;

  // A search across every group can replace the filters without moving the field or the results.
  readonly status?: string | undefined;
}

const row = css({
  display: 'flex',
  flexShrink: '0',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: '3',
  minWidth: '0',
});

const filters = css({
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  justifyContent: 'space-between',
  minWidth: '0',
  gap: '3',
  '&[aria-hidden=true]': { visibility: 'hidden' },
});

const status = css({
  color: 'text.muted',
  textStyle: 'noteStrong',
  truncate: true,
  position: 'absolute',
  insetInline: '0',
  top: '50%',
  transform: 'translateY(-50%)',
});

export function SearchToolbar(props: SearchToolbarProps): ReactNode {
  return (
    <div className={row}>
      <div className={css({ flex: '999 1 16rem', minWidth: '0' })}>{props.search}</div>
      <div
        className={css({ position: 'relative', flex: '1 1 auto', minWidth: '0', maxWidth: 'full' })}
      >
        <div
          className={filters}
          aria-hidden={props.status !== undefined}
          inert={props.status !== undefined}
        >
          {props.children}
        </div>
        {props.status === undefined ? null : (
          <p className={status} role="status">
            {props.status}
          </p>
        )}
      </div>
    </div>
  );
}
