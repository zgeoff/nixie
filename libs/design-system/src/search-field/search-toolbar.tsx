import type { ReactNode } from 'react';
import { useRef } from 'react';
import { css, cva } from '../styled-system/css';
import { TextAction } from '../text-action/text-action.tsx';
import { isDrawn } from '../utils/is-drawn.ts';

interface SearchToolbarProps {
  readonly search: ReactNode;

  // the filters beside the search
  readonly children?: ReactNode;

  // A search across every group can replace the filters without moving the field or the results.
  readonly status?: string | undefined;
  readonly isSticky?: boolean;

  // shows "Clear filters" while set
  readonly onClear?: (() => void) | undefined;
}

const row = cva({
  base: {
    display: 'flex',
    flexShrink: '0',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: '3',
    minWidth: '0',
  },
  variants: {
    isSticky: {
      false: {},
      true: {
        '@media (max-height: 35rem)': { position: 'static' },
        backgroundColor: 'canvas',
        marginBlock: '-2',
        paddingBlock: '2',
        position: 'sticky',
        top: '0',
        zIndex: '2',
      },
    },
  },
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
  '[aria-hidden=true] + &': {
    position: 'absolute',
    insetInline: '0',
    top: '50%',
    transform: 'translateY(-50%)',
  },
});

export function SearchToolbar(props: SearchToolbarProps): ReactNode {
  const ref = useRef<HTMLDivElement>(null);
  const onClear = props.onClear;
  const hasFilters = isDrawn(props.children) || onClear !== undefined;

  return (
    <div className={row({ isSticky: props.isSticky === true })} ref={ref}>
      <div className={css({ flex: '999 1 16rem', minWidth: '0' })}>{props.search}</div>
      {hasFilters || props.status !== undefined ? (
        <div
          className={css({
            position: 'relative',
            flex: '1 1 auto',
            minWidth: '0',
            maxWidth: 'full',
          })}
        >
          {hasFilters ? (
            <div
              className={filters}
              aria-hidden={props.status !== undefined}
              inert={props.status !== undefined}
            >
              {props.children}
              {onClear === undefined ? null : (
                <TextAction
                  size="note"
                  onClick={() => {
                    onClear();

                    // The button goes once nothing is filtered, and would take the focus with it.
                    ref.current?.querySelector<HTMLInputElement>('input[type=search]')?.focus();
                  }}
                >
                  Clear filters
                </TextAction>
              )}
            </div>
          ) : null}
          {props.status === undefined ? null : (
            <p className={status} role="status">
              {props.status}
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}
