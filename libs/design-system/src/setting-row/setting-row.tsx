import type { ReactNode } from 'react';
import { useId } from 'react';
import { css, cva } from '../styled-system/css';
import { isDrawn } from '../utils/is-drawn.ts';

const rowStyles = css({
  borderBottomWidth: '1px',
  borderColor: 'border.hairline',
  display: 'flex',
  flexDirection: 'column',
  gap: '3',
  minWidth: '0',
  overflowWrap: 'anywhere',
  paddingBlock: '4',
});

const lineStyles = css({ display: 'flex', gap: '3', minHeight: '44px', minWidth: '0' });

const iconStyles = css({
  backgroundColor: 'bg.slip',
  borderRadius: 'panelField',
  color: 'text',
  display: 'grid',
  flexShrink: 0,
  height: '44px',
  placeItems: 'center',
  width: '44px',
});

const bodyStyles = cva({
  base: {
    columnGap: '4',
    display: 'flex',
    flex: '1',
    minWidth: '0',
    rowGap: '2',
  },
  variants: {
    isWide: {
      false: { alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-between' },
      true: { flexDirection: 'column' },
    },
  },
});

const wordsStyles = cva({
  base: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1',
    justifyContent: 'center',
    minWidth: '0',
  },
  variants: { isWide: { false: { flex: '1 1 9rem' }, true: {} } },
});

const mutedStyles = css({ color: 'text.muted', textStyle: 'note' });

interface SettingControlIDs {
  readonly labelledBy: string;
  readonly describedBy: string | undefined;
}

interface SettingRowProps {
  readonly label: string;
  readonly hint?: ReactNode;
  readonly icon?: ReactNode;
  readonly status?: ReactNode;
  readonly isWide?: boolean;
  readonly control: (ids: SettingControlIDs) => ReactNode;
  readonly children?: ReactNode;
}

// One setting: what it is, and the control that changes it. Give the control both IDs, so that a
// screen reader reads the label, how it stands and the hint with it.
export function SettingRow(props: SettingRowProps): ReactNode {
  const id = useId();
  const isWide = props.isWide === true;
  const labelID = `${id}-label`;
  const statusID = isDrawn(props.status) ? `${id}-status` : undefined;
  const hintID = isDrawn(props.hint) ? `${id}-hint` : undefined;
  const describedBy = [statusID, hintID].filter((part) => part !== undefined).join(' ');

  return (
    <div className={rowStyles}>
      <div className={lineStyles}>
        {isDrawn(props.icon) && (
          <span aria-hidden="true" className={iconStyles}>
            {props.icon}
          </span>
        )}
        <div className={bodyStyles({ isWide })}>
          <div className={wordsStyles({ isWide })}>
            <span className={css({ textStyle: 'menuPlace' })} id={labelID}>
              {props.label}
            </span>
            {statusID !== undefined && (
              <div className={css({ textStyle: 'noteStrong' })} id={statusID}>
                {props.status}
              </div>
            )}
            {hintID !== undefined && (
              <div className={mutedStyles} id={hintID}>
                {props.hint}
              </div>
            )}
          </div>
          <div className={css({ maxWidth: 'full', minWidth: '0' })}>
            {props.control({
              describedBy: describedBy === '' ? undefined : describedBy,
              labelledBy: labelID,
            })}
          </div>
        </div>
      </div>
      {isDrawn(props.children) && <div>{props.children}</div>}
    </div>
  );
}
