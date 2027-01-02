import type { Tone } from '@heynixie/design-system';
import { Notice } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';

interface PageNoticeProps {
  readonly tone: Tone;
  readonly action?: ReactNode;
  readonly children: ReactNode;
}

// As wide as the conversation, which it stands above.
const place = css({
  marginInline: 'auto',
  maxWidth: '3xl',
  paddingBlock: '1',
  paddingInline: { base: '2', md: '4' },
  width: 'full',
});

// What the shell says above every page.
export function PageNotice(props: PageNoticeProps): ReactNode {
  return (
    <div className={place}>
      <Notice {...props} />
    </div>
  );
}
