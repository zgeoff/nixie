import type { ReactNode } from 'react';
import { css } from '../../../styled-system/css';

interface ConnectionHeadingProps {
  readonly title: string;
  readonly needsSetup: boolean | undefined;
  readonly children: ReactNode;
}

export function ConnectionHeading(props: ConnectionHeadingProps): ReactNode {
  return (
    <h1
      className={css({
        display: 'flex',
        alignItems: 'center',
        gap: '4',
        textStyle: 'pageTitle',
        _phone: { textStyle: 'pageTitlePhone' },
      })}
    >
      {props.needsSetup === undefined ? null : (
        <span
          aria-hidden="true"
          data-setup={props.needsSetup}
          className={css({
            display: 'grid',
            placeItems: 'center',
            width: '48px',
            height: '48px',
            flexShrink: 0,
            borderRadius: 'panelField',
            borderWidth: 'block',
            borderColor: 'border.block',
            backgroundColor: 'bright.sky',
            color: 'text.onBright',
            transform: 'rotate(-6deg)',
            '&[data-setup=true]': { backgroundColor: 'bright.pink' },
          })}
        >
          {props.children}
        </span>
      )}
      {props.title}
    </h1>
  );
}
