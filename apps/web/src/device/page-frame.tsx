import type { ReactNode, Ref } from 'react';
import { css } from '../styled-system/css';

interface PageFrameProps {
  readonly region: string;
  readonly source: string;
  readonly ref?: Ref<HTMLIFrameElement>;
}

const frameStyle = css({ border: '0', display: 'block', height: '100%', width: '100%' });

export function PageFrame(props: PageFrameProps): ReactNode {
  return (
    <iframe
      className={frameStyle}
      data-testid={`page-${props.region}`}
      ref={props.ref}
      referrerPolicy="no-referrer"
      sandbox="allow-scripts"
      src={props.source}
      title={`Page ${props.region}`}
    />
  );
}
