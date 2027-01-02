import { Inline } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';

interface CallStripProps {
  // names the strip for a screen reader
  readonly label: string;
  readonly title?: string;

  // whether a screen reader says the title when it changes
  readonly isAnnounced?: boolean;
  readonly children?: ReactNode;
  readonly actions: ReactNode;
}

const strip = css({
  alignItems: 'center',
  columnGap: '4',
  display: 'flex',
  flexWrap: 'wrap',
  justifyContent: 'space-between',
  rowGap: '2',
});

const heading = css({ textStyle: 'listTitle', _phone: { textStyle: 'listTitlePhone' } });

// How a call stands, and at the far end what you can do about it.
export function CallStrip(props: CallStripProps): ReactNode {
  return (
    <section aria-label={props.label} className={strip}>
      <div>
        {props.title === undefined ? null : (
          <p className={heading} role={props.isAnnounced === true ? 'status' : undefined}>
            {props.title}
          </p>
        )}
        {props.children}
      </div>
      <Inline>{props.actions}</Inline>
    </section>
  );
}
