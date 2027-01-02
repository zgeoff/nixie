import type { ReactNode } from 'react';
import { css } from '../../../styled-system/css';

interface VersionListProps {
  readonly children: ReactNode;
}

interface VersionRowProps {
  readonly title: ReactNode;
  readonly when?: ReactNode;
  readonly selected?: boolean;
  readonly children?: ReactNode;
}

const row = css({
  borderRadius: 'panelField',
  display: 'grid',
  gap: '1',
  position: 'relative',
  padding: '3',
  color: 'text.muted',
  textStyle: 'note',
  overflowWrap: 'anywhere',
  '&[data-selected]': { backgroundColor: 'bg.waiting', color: 'text' },
  '&[data-selected] > div:first-child::before': {
    content: "''",
    display: 'inline-block',
    width: '10px',
    height: '10px',
    borderRadius: '3px',
    borderWidth: '1.5px',
    borderColor: 'border.block',
    backgroundColor: 'bright.sky',
    transform: 'rotate(-8deg)',
    flexShrink: 0,
  },
  '&:has(:focus-visible)': { outline: '3px solid', outlineColor: 'border.focus' },
  '&:has(> div:first-child :is(button,a):hover)': { backgroundColor: 'bg.slip' },
});

const title = css({
  display: 'flex',
  alignItems: 'center',
  gap: '2',
  textStyle: 'noteStrong',
  '& :is(a,button)': {
    color: 'text',
    cursor: 'pointer',
    outline: 'none',
    textAlign: 'start',
    _after: { content: "''", position: 'absolute', inset: 0 },
  },
});

export function VersionList(props: VersionListProps): ReactNode {
  return <ol className={css({ display: 'grid', gap: '1', minWidth: '0' })}>{props.children}</ol>;
}

export function VersionRow(props: VersionRowProps): ReactNode {
  return (
    <li className={row} data-selected={props.selected === true ? true : undefined}>
      <div className={title} data-version-title="">
        {props.title}
      </div>
      {props.when}
      {props.children}
    </li>
  );
}
