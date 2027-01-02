import type { ComponentProps, ReactNode } from 'react';
import { css } from '../styled-system/css';

interface DisclosureProps extends Omit<ComponentProps<'details'>, 'title'> {
  readonly label: ReactNode;
  readonly detail?: ReactNode;
}

const trigger = css({
  display: 'flex',
  alignItems: 'center',
  gap: '10px',
  minWidth: '0',
  minHeight: '44px',
  paddingInline: '12px',
  paddingBlock: '7px',
  color: 'text',
  textStyle: 'menuPlace',
  listStyle: 'none',
  cursor: 'pointer',
  borderRadius: 'panelField',
  overflowWrap: 'anywhere',
  '&::-webkit-details-marker': { display: 'none' },
  _hoverable: { _hover: { backgroundColor: 'bg.slip' } },
  'details[open] > &': { backgroundColor: 'bg.waiting' },
});

// The detail moves below a label that leaves it no room.
const words = css({
  alignItems: 'center',
  columnGap: '10px',
  display: 'flex',
  flex: '1',
  flexWrap: 'wrap',
  justifyContent: 'space-between',
  minWidth: '0',
});

const toggle = css({
  display: 'grid',
  placeItems: 'center',
  flexShrink: 0,
  width: '24px',
  height: '21px',
  backgroundColor: 'bg.raised',
  color: 'text',
  borderRadius: '8px',
  borderWidth: '1.5px',
  borderColor: 'border.press',
  boxShadow: '0 2px 0 {colors.lip.plain}',
  transition: 'transform 140ms ease-out',
  'details[open] > summary > &': {
    backgroundColor: 'bright.sky',
    color: 'text.onBright',
    boxShadow: '0 2px 0 {colors.lip.sky}',
    '& path:last-child': { display: 'none' },
  },
  'summary:active > &': { transform: 'translateY(2px)', boxShadow: 'none' },
});

export function Disclosure(props: DisclosureProps): ReactNode {
  const { children, label, detail, ...rest } = props;

  return (
    <details {...rest}>
      <summary className={trigger}>
        <span aria-hidden="true" className={toggle}>
          <svg
            width="14"
            height="14"
            viewBox="0 0 14 14"
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
            strokeWidth="2.1"
          >
            <path d="M2 7h10" />
            <path d="M7 2v10" />
          </svg>
        </span>
        <span className={words}>
          <span className={css({ minWidth: '0' })}>{label}</span>
          {detail === undefined ? null : (
            <span className={css({ color: 'text.muted', minWidth: '0', textStyle: 'note' })}>
              {detail}
            </span>
          )}
        </span>
      </summary>
      <div className={css({ paddingBlock: '3', minWidth: '0', overflowWrap: 'anywhere' })}>
        {children}
      </div>
    </details>
  );
}
