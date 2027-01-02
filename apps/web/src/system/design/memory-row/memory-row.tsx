import type { ReactNode } from 'react';
import { css } from '../../../styled-system/css';
import { TickBox } from '../tick-box/tick-box.tsx';

const rowStyles = css({
  '& :is(a, input)': { scrollMarginBlock: '8rem' },
  borderBottomWidth: '1px',
  borderColor: 'border.hairline',
  _phone: { alignItems: 'flex-start', gap: '14px', minHeight: '0', paddingBlock: '10px' },
  alignItems: 'center',
  display: 'flex',
  gap: '16px',
  minHeight: '52px',
  paddingBlock: '14px',
  position: 'relative',
});

const wordsStyles = css({
  _phone: { alignItems: 'stretch', flexDirection: 'column', gap: '3px' },
  alignItems: 'center',
  display: 'flex',
  flex: '1',
  gap: '16px',
  minWidth: '0',
});

// Keep the checkbox above the link that covers the row.
const textStyles = css({
  '& a::after': { borderRadius: 'tick', content: "''", inset: '0', position: 'absolute' },
  '& a:focus-visible': {
    _after: {
      outlineColor: 'border.focus',
      outlineStyle: 'solid',
      outlineWidth: '3px',
    },
    outline: 'none',
  },
  '& a': {
    _hoverable: {
      _hover: {
        textDecorationLine: 'underline',
        textDecorationThickness: '1.5px',
        textUnderlineOffset: '4px',
      },
    },
  },
  _phone: { textStyle: 'listWordsPhone' },
  backgroundColor: 'transparent',
  color: 'text',

  flex: '1',
  minWidth: '0',
  overflowWrap: 'anywhere',
  padding: '0',
  textAlign: 'left',
  textStyle: 'listWords',
});

const tickStyles = css({ display: 'flex', position: 'relative', zIndex: 1, flexShrink: 0 });

const detailStyles = css({
  _phone: { textStyle: 'note', width: 'full' },
  color: 'text.muted',
  textStyle: 'listDetail',
  width: '42%',
  overflowWrap: 'anywhere',
});

interface MemoryRowProps {
  readonly children: ReactNode;
  readonly detail: ReactNode;
  readonly isDisabled: boolean;
  readonly isPicked: boolean;
  readonly label: string;
  readonly onPick?: ((picked: boolean) => void) | undefined;
}

export function MemoryRow(props: MemoryRowProps): ReactNode {
  return (
    <li className={rowStyles} aria-label={props.label}>
      {props.onPick === undefined ? null : (
        <span className={tickStyles}>
          <TickBox
            label={`Pick ${props.label}`}
            isTicked={props.isPicked}
            disabled={props.isDisabled}
            onTick={props.onPick}
          />
        </span>
      )}
      <div className={wordsStyles}>
        <div className={textStyles}>{props.children}</div>
        <div className={detailStyles}>{props.detail}</div>
      </div>
    </li>
  );
}
