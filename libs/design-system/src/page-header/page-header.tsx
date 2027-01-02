import type { ReactNode, Ref } from 'react';
import { css } from '../styled-system/css';
import { isDrawn } from '../utils/is-drawn.ts';

const headerStyles = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '2',
  minWidth: '0',
});

// A way back can draw nothing of its own accord.
const backStyles = css({ _empty: { display: 'none' } });

const rowStyles = css({
  alignItems: 'flex-start',
  columnGap: '4',
  display: 'flex',
  flexWrap: 'wrap',
  justifyContent: 'space-between',
  rowGap: '3',
});

// on a phone, a small action stays beside the title and a wide one goes below it
const wordsStyles = css({
  _phone: { flexBasis: '60%', flexGrow: 1 },
  display: 'flex',
  flexDirection: 'column',
  gap: '2',
  minWidth: '0',
});

const nameStyles = css({ alignItems: 'center', display: 'flex', gap: '4', minWidth: '0' });

const titleStyles = css({
  _phone: { textStyle: 'pageTitlePhone' },
  lineHeight: '1.15',
  minWidth: '0',
  outline: 'none',
  overflowWrap: 'anywhere',
  textStyle: 'pageTitle',
});

const tileStyles = css({
  backgroundColor: 'bg.slip',
  borderColor: 'border.slip',
  borderRadius: 'panelField',
  borderStyle: 'solid',
  borderWidth: 'thin',
  color: 'text',
  display: 'grid',
  flexShrink: 0,
  height: '48px',
  placeItems: 'center',
  transform: 'rotate(-6deg)',
  width: '48px',
});

// beside the first line of the title
const actionsStyles = css({
  _phone: { minHeight: '0' },
  alignItems: 'center',
  display: 'flex',
  flexWrap: 'wrap',
  gap: '2',
  maxWidth: 'full',
  minHeight: '53px',
});

const factsStyles = css({ color: 'text.muted', overflowWrap: 'anywhere', textStyle: 'listDetail' });

interface PageHeaderProps {
  readonly title: string;
  readonly back?: ReactNode;
  readonly actions?: ReactNode;
  readonly facts?: ReactNode;
  readonly icon?: ReactNode;
  readonly titleRef?: Ref<HTMLHeadingElement>;
}

// The name of the page. The title takes the focus when a dialog closes and what opened it is gone.
export function PageHeader(props: PageHeaderProps): ReactNode {
  return (
    <header className={headerStyles}>
      {isDrawn(props.back) && <div className={backStyles}>{props.back}</div>}
      <div className={rowStyles}>
        <div className={wordsStyles}>
          <div className={nameStyles}>
            {isDrawn(props.icon) && (
              <span aria-hidden="true" className={tileStyles}>
                {props.icon}
              </span>
            )}
            <h1 className={titleStyles} ref={props.titleRef} tabIndex={-1}>
              {props.title}
            </h1>
          </div>
          {isDrawn(props.facts) && <div className={factsStyles}>{props.facts}</div>}
        </div>
        {isDrawn(props.actions) && <div className={actionsStyles}>{props.actions}</div>}
      </div>
    </header>
  );
}
