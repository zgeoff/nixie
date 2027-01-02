import type { ComponentProps, ReactNode } from 'react';
import { css, cva, cx } from '../styled-system/css';
import { isDrawn } from '../utils/is-drawn.ts';

const rowStyles = css({
  '&[hidden]': { display: 'none' },
  borderBottomWidth: '1px',
  borderColor: 'border.hairline',
  minWidth: '0',
  overflowWrap: 'anywhere',
  scrollMarginBlock: '8rem',
});

const lineStyles = css({
  _phone: { alignItems: 'flex-start' },
  alignItems: 'center',
  display: 'flex',
  gap: '3',
  minHeight: '44px',
  paddingBlock: 'var(--row-padding)',
  position: 'relative',
});

// On a phone it lines up with the first line of the title.
const leadStyles = css({
  _phone: { minHeight: 'var(--row-line)' },
  alignItems: 'center',
  display: 'flex',
  flexShrink: 0,
});

const bodyStyles = css({
  alignItems: 'center',
  columnGap: '3',
  display: 'flex',
  flex: '1',
  flexWrap: 'wrap',
  justifyContent: 'space-between',
  minHeight: 'var(--row-line)',
  minWidth: '0',
  rowGap: '2',
});

const wordsStyles = css({
  display: 'flex',
  flex: '1 1 9rem',
  flexDirection: 'column',
  gap: '1',
  minWidth: '0',
});

const nameStyles = css({
  alignItems: 'center',
  columnGap: '2',
  display: 'flex',
  flexWrap: 'wrap',
  minWidth: '0',
  rowGap: '1',
});

const titleStyles = cva({
  base: {
    '& :is(a, button)': {
      color: 'text',
      cursor: 'pointer',
      textAlign: 'start',
      textDecorationColor: 'borderStrong',
      textUnderlineOffset: '4px',
      _phone: { minHeight: '0' },
      _touch: { minHeight: '0' },
      _after: { content: '""', position: 'absolute' },
      _hoverable: {
        _hover: {
          textDecorationColor: 'currentColor',
          textDecorationLine: 'underline',
          textDecorationThickness: '1.5px',
        },
      },
    },
    fontSize: 'var(--row-title)',
    lineHeight: '1.3',
    minWidth: '0',
    textStyle: 'panelTitle',
  },
  variants: {
    linkArea: {
      // a finger gets 44 px round the words, with no change to the line
      title: {
        '& :is(a, button)': {
          _after: { height: 'max(100%, 44px)', insetInline: '0', top: '50%', translate: '0 -50%' },
          position: 'relative',
          textDecorationLine: 'underline',
          textDecorationThickness: '1px',
        },
      },
      row: {
        '& :is(a, button)': {
          _after: { borderRadius: 'tick', inset: '0' },
          _focusVisible: {
            _after: {
              outlineColor: 'border.focus',
              outlineOffset: '-3px',
              outlineStyle: 'solid',
              outlineWidth: '3px',
            },
            outline: 'none',
          },
          textDecorationLine: 'none',
        },
      },
    },
  },
});

// Lies over the title's link where it holds a control, and lets a press on anything else reach the link.
const overStyles = css({
  '& :is(a, button, input, label, select, textarea, summary, dialog, [popover])': {
    pointerEvents: 'auto',
  },
  pointerEvents: 'none',
  position: 'relative',
  zIndex: 1,
});

const factsStyles = css({ color: 'text.muted', textStyle: 'note' });

const endStyles = css({
  alignItems: 'center',
  display: 'flex',
  flexWrap: 'wrap',
  fontVariantNumeric: 'tabular-nums',
  gap: '2',
  maxWidth: 'full',
});

// The row draws the line under itself, so a list that ends it draws none.
const openedStyles = css({
  '& > ul:last-child > li:last-child': { borderBottomWidth: '0' },
  minWidth: '0',
  paddingBottom: 'var(--row-padding)',
});

interface RowProps extends Omit<ComponentProps<'li'>, 'className' | 'style' | 'title'> {
  readonly title: ReactNode;
  readonly titleLevel?: 2 | 3 | 4;
  readonly lead?: ReactNode;
  readonly mark?: ReactNode;
  readonly facts?: ReactNode;
  readonly end?: ReactNode;
  readonly linkArea?: 'title' | 'row';
}

// One thing in a list. Its children open under it, at its full width.
export function Row(props: RowProps): ReactNode {
  const {
    children,
    end,
    facts,
    lead,
    linkArea = 'title',
    mark,
    title,
    titleLevel,
    ...itemProps
  } = props;

  const Title = titleLevel === undefined ? 'div' : (`h${titleLevel}` as const);
  const over = linkArea === 'row' ? overStyles : undefined;

  return (
    <li {...itemProps} className={rowStyles}>
      <div className={lineStyles}>
        {isDrawn(lead) && <div className={cx(leadStyles, over)}>{lead}</div>}
        <div className={bodyStyles}>
          <div className={wordsStyles}>
            <div className={nameStyles}>
              <Title className={titleStyles({ linkArea })}>{title}</Title>
              {mark}
            </div>
            {isDrawn(facts) && <div className={cx(factsStyles, over)}>{facts}</div>}
          </div>
          {isDrawn(end) && <div className={cx(endStyles, over)}>{end}</div>}
        </div>
      </div>
      {isDrawn(children) && <div className={openedStyles}>{children}</div>}
    </li>
  );
}
