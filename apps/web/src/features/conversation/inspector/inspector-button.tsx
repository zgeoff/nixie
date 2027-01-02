import type { ComponentProps } from 'react';
import { css } from '../../../styled-system/css';
import { Sheen } from '../../../system/design/sheen/sheen.tsx';

const paths = {
  raw: 'M8 6l-6 6 6 6m8-12 6 6-6 6',
  copy: 'M9 3h11v14H9zM4 7v14h11',
  earlier: 'M12 21V3m-7 7 7-7 7 7',
  later: 'M12 3v18m-7-7 7 7 7-7',
  close: 'M5 5l14 14M5 19 19 5',
};

interface InspectorButtonProps extends Omit<
  ComponentProps<'button'>,
  'children' | 'className' | 'type'
> {
  readonly symbol: keyof typeof paths;
  readonly label: string;
}

const button = css({
  '&[data-close]': { order: 1 },
  flexShrink: 0,
  display: 'grid',
  placeItems: 'center',
  position: 'relative',
  width: '40px',
  height: '40px',
  borderWidth: 'press',
  borderRadius: 'round',
  borderColor: 'border.press',
  color: 'text',
  backgroundColor: 'bg.raised',
  boxShadow: 'inset 0 -4px 0 {colors.lip.plain}',
  paddingBottom: '3px',
  cursor: 'pointer',
  _hover: { backgroundColor: 'bg.slip' },
  _pressed: {
    backgroundColor: 'bright.sky',
    color: 'text.onBright',
    boxShadow: 'inset 0 -4px 0 {colors.lip.sky}',
  },
  _disabled: { backgroundColor: 'bg.slip', opacity: 0.5, cursor: 'default' },
  _focusVisible: { outline: '2px solid', outlineColor: 'border.focus', outlineOffset: '2px' },
  _touch: { _before: { content: '""', position: 'absolute', inset: '-2px' } },
});

export function InspectorButton(props: InspectorButtonProps) {
  const { symbol, label, ...rest } = props;

  return (
    <button
      data-close={symbol === 'close' || undefined}
      type="button"
      className={button}
      aria-label={label}
      title={label}
      {...rest}
    >
      <span className={css({ display: 'grid', placeItems: 'center' })}>
        <Sheen size="40" tone="plain" />
        <svg
          aria-hidden="true"
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d={paths[symbol]} />
        </svg>
      </span>
    </button>
  );
}
