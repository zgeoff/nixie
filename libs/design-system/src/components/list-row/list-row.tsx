import { css, cx } from '@heynixie/styled-system';
import type { ComponentProps } from 'react';
import { focusRingStyles } from '../focus-ring/focus-ring-styles.ts';
import type { IconName } from '../icon/icon.tsx';
import { Icon } from '../icon/icon.tsx';

const rowStyles = css({
  _phone: { height: '[47px]' },
  alignItems: 'center',
  backgroundColor: '[transparent]',
  borderColor: 'border.hairline',
  borderTopStyle: 'solid',
  borderTopWidth: '[1px]',
  color: 'text',
  cursor: 'pointer',
  display: 'flex',
  gap: '12',
  height: '[45px]',
  padding: '0',
  textAlign: 'left',
  width: 'full',
});

const labelStyles = css({
  'button:is(:hover, [data-hover]) > &': {
    _hoverable: {
      textDecorationLine: 'underline',
      textDecorationThickness: '[1.5px]',
      textUnderlineOffset: '[4px]',
    },
  },
  flex: '[1]',
  minWidth: '[0]',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  textStyle: 'listWordsPhone',
  whiteSpace: 'nowrap',
});

const detailStyles = css({ color: 'text.muted', flexShrink: 0, textStyle: 'listDetail' });

export interface ListRowProps extends Omit<
  ComponentProps<'button'>,
  'children' | 'className' | 'style'
> {
  readonly detail?: string;
  readonly icon?: IconName;
  readonly label: string;
}

// One line of an index, which opens what it names
export function ListRow(props: ListRowProps) {
  const { detail, icon, label, ...buttonProps } = props;

  return (
    <button type="button" {...buttonProps} className={cx(rowStyles, focusRingStyles)}>
      <span className={labelStyles}>{label}</span>
      {detail !== undefined && <span className={detailStyles}>{detail}</span>}
      {icon !== undefined && (
        <span className={detailStyles}>
          <Icon name={icon} size="20" />
        </span>
      )}
    </button>
  );
}
