import type { ReactNode } from 'react';
import { css } from '../styled-system/css';
import { buildMailFrameDocument } from './build-mail-frame-document';

export interface ApprovalMailHTMLProps {
  readonly html: string;
}

const frame = css({
  backgroundColor: 'white',
  borderRadius: 'md',
  borderWidth: '1px',
  height: '20rem',
  width: '100%',
});

// A mail's HTML body in a frame that holds nothing of nixie: no sandbox token, so it runs no script
// and has an opaque origin, no referrer, and a policy of its own that loads nothing remote.
export function ApprovalMailHTML(props: ApprovalMailHTMLProps): ReactNode {
  return (
    <iframe
      className={frame}
      referrerPolicy="no-referrer"
      sandbox=""
      srcDoc={buildMailFrameDocument(props.html)}
      title="The HTML version of this mail"
    />
  );
}
