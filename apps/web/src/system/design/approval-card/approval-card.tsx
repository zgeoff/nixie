import type { ComponentProps, ReactNode } from 'react';
import { cva } from '../../../styled-system/css';

const cardStyles = cva({
  base: {
    borderRadius: 'bar',
    borderStyle: 'solid',
    borderWidth: 'block',
    minWidth: '0',
    overflowWrap: 'anywhere',
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
    lineHeight: 'normal',
    '& :is(button):focus-visible': {
      outline: '2px solid',
      outlineColor: 'link',
      outlineOffset: '2px',
    },
  },
  variants: {
    expanded: {
      false: {
        backgroundColor: 'bg.waiting',
        borderColor: 'border.waiting',
        paddingLeft: '18px',
        paddingRight: '12px',
        paddingBlock: '8px',
        boxShadow: 'inset 0 0 0 0.25px {colors.border.waiting}',
      },
      true: {
        backgroundColor: 'bg.approval',
        borderColor: 'border.approval',
        paddingBlock: '20px',
        paddingInline: '22px',
        _phone: { padding: '14px' },
      },
    },
    waiting: {
      true: { backgroundColor: 'bg.needsYou', boxShadow: '5px 6px 0 {colors.bg.approvalSlip}' },
      false: {},
    },
  },
});

interface ApprovalCardProps extends ComponentProps<'section'> {
  readonly expanded: boolean;
  readonly waiting: boolean;
}

export function ApprovalCard(props: ApprovalCardProps): ReactNode {
  const { expanded, waiting, ...section } = props;

  return <section {...section} className={cardStyles({ expanded, waiting })} />;
}
