import type { ReactNode } from 'react';
import { css } from '../styled-system/css';

interface DialogBodyProps {
  readonly heading: string;
  readonly contentID?: string;
  readonly children: ReactNode;
}

const body = css({
  display: 'flex',
  flex: '1 1 auto',
  flexDirection: 'column',
  gap: '4',
  minHeight: '0',
  minWidth: '0',
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  padding: { base: '4', md: '6' },
  scrollbarWidth: 'thin',

  // A question has no line above its buttons, so the two share the room between them.
  '&:has(+ [data-size=question])': { paddingBottom: '2' },
});

const headingStyles = css({
  textStyle: 'listTitle',
  _phone: { textStyle: 'listTitlePhone' },
});

const content = css({ display: 'flex', flexDirection: 'column', gap: '4', minWidth: '0' });

export function DialogBody(props: DialogBodyProps): ReactNode {
  return (
    <div className={body}>
      <h2 className={headingStyles}>{props.heading}</h2>
      <div className={content} id={props.contentID}>
        {props.children}
      </div>
    </div>
  );
}
