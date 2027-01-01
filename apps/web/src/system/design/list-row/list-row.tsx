import { css } from '../../../styled-system/css';
import type { IconName } from '../icon/icon.tsx';
import { Icon } from '../icon/icon.tsx';

const rowStyles = css({
  _phone: { height: '47px' },
  alignItems: 'center',
  backgroundColor: 'transparent',
  borderColor: 'border.hairline',
  borderTopStyle: 'solid',
  borderTopWidth: '1px',
  color: 'text',
  cursor: 'pointer',
  display: 'flex',
  gap: '12px',
  height: '45px',
  padding: '0',
  textAlign: 'left',
  width: 'full',
});

const labelStyles = css({
  ':is(button, a):is(:hover, [data-hover]) > span > &': {
    _hoverable: {
      textDecorationLine: 'underline',
      textDecorationThickness: '1.5px',
      textUnderlineOffset: '4px',
    },
  },
  flex: '1',
  minWidth: '0',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  textStyle: 'listWordsPhone',
  whiteSpace: 'nowrap',
});

const detailStyles = css({ color: 'text.muted', flexShrink: 0, textStyle: 'listDetail' });

interface ListRowProps {
  readonly detail?: string;
  readonly icon?: IconName;
  readonly label: string;
}

// A link opens a note. A button expands a file in place.
export function ListRow(props: ListRowProps) {
  return (
    <span className={rowStyles}>
      <span className={labelStyles} title={props.label}>
        {props.label}
      </span>
      {props.detail !== undefined && <span className={detailStyles}>{props.detail}</span>}
      {props.icon !== undefined && (
        <span className={detailStyles}>
          <Icon name={props.icon} size="20" />
        </span>
      )}
    </span>
  );
}
