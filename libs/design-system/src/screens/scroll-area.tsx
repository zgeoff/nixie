import { css } from '@heynixie/styled-system';
import type { KeyboardEvent, ReactNode, RefObject } from 'react';
import { useLayoutEffect, useState } from 'react';

// Set out past what it holds on each side, so nothing that leans out of a row is cut off. The space
// at the top and foot keeps a focused row clear of the edge and of a heading that sticks there.
const areaStyles = css({
  '&:focus-visible': {
    outlineColor: 'border.focus',
    outlineOffset: '[-3px]',
    outlineStyle: 'solid',
    outlineWidth: '[3px]',
  },
  _phone: { marginInline: '[-20px]', paddingInline: '20', scrollbarWidth: '[none]' },
  flex: '[1]',
  marginLeft: '[-24px]',
  marginRight: '[-34px]',
  minHeight: '[0]',
  overflowX: 'hidden',
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  paddingBottom: '24',
  paddingInline: '24',
  scrollPaddingBottom: '[24px]',
  scrollPaddingTop: '[60px]',
  scrollbarColor: '[{colors.border.hairline} transparent]',
  scrollbarGutter: 'stable',
  scrollbarWidth: 'thin',
});

interface ScrollAreaProps {
  readonly areaRef?: RefObject<HTMLDivElement | null>;
  readonly children: ReactNode;
  readonly label: string;
  readonly onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void;

  // how far down it starts, for a user who comes back to it
  readonly startTop?: number;
}

// The one part of a page that scrolls while the rest stays in view
export function ScrollArea(props: ScrollAreaProps) {
  const areaRef = props.areaRef;

  // a later start is for the next area
  const [startTop] = useState(props.startTop ?? 0);

  useLayoutEffect(() => {
    const area = areaRef?.current;

    if (area !== undefined && area !== null) {
      area.scrollTop = startTop;
    }
  }, [areaRef, startTop]);

  return (
    <div
      aria-label={props.label}
      className={areaStyles}
      onKeyDown={props.onKeyDown}
      ref={areaRef}
      role="region"
      tabIndex={0}
    >
      {props.children}
    </div>
  );
}
