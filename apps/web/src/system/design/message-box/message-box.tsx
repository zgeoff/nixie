import type { ComponentProps, ReactNode, Ref } from 'react';
import { css } from '../../../styled-system/css';
import { Icon } from '../icon/icon.tsx';
import { Pressable } from '../pressable/pressable.tsx';
import { Send } from '../send/send.tsx';

// the lip marks where the box stands: the box itself never presses or rises
const formStyles = css({
  '&:has(textarea:focus), &[data-focus-visible]': {
    outlineColor: 'border.focus',
    outlineOffset: '3px',
    outlineStyle: 'solid',
    outlineWidth: '3px',
  },
  _phone: { borderRadius: '29px' },
  backgroundColor: 'lip.plain',
  borderColor: 'border.card',
  borderRadius: '33px',
  borderStyle: 'solid',
  borderWidth: 'press',
  boxShadow: '0 0 0 0.5px {colors.border.card}',
  paddingBottom: '6px',
  width: 'full',
});

const faceStyles = css({
  _phone: {
    borderRadius: 'calc(29px - 1.5 * {borderWidths.press})',
    gap: '12px',
    minHeight: 'calc(52px - 2 * {borderWidths.press})',
    paddingLeft: 'calc(16px - {borderWidths.press})',
    paddingRight: 'calc(7px - {borderWidths.press})',

    // Give the opening message a line of its own when the action has a text label.
    '&[data-labelled]': {
      display: 'grid',
      gridTemplateColumns: '1fr auto',
      rowGap: '2',
      paddingBlockStart: '3',
      paddingBlockEnd: '1',
      '& > textarea': {
        gridRow: '1',
        gridColumn: '1 / -1',
        width: 'full',
        paddingInlineEnd: '2',
      },
      '& > details': { justifySelf: 'start' },
    },
  },
  alignItems: 'center',
  backgroundColor: 'bg.raised',
  borderRadius: 'calc(33px - 1.5 * {borderWidths.press})',
  display: 'flex',
  gap: '14px',
  minHeight: 'calc(60px - 2 * {borderWidths.press})',
  paddingLeft: 'calc(20px - {borderWidths.press})',
  paddingRight: 'calc(9px - {borderWidths.press})',
  paddingBlock: '2px',
});

const inputStyles = css({
  _phone: { textStyle: 'fieldPhone' },
  fieldSizing: 'content',
  borderWidth: '0',
  borderRadius: '0',
  minHeight: '1lh',
  lineHeight: '1.4',
  maxHeight: '40dvh',
  padding: '0',
  resize: 'none',
  _placeholder: { color: 'text.muted' },
  backgroundColor: 'transparent',
  color: 'text',
  flex: '1',
  minWidth: '0',
  outline: 'none',
  textStyle: 'field',
});

// each button is 44 by 44 to the touch, and takes the room of its icon alone
const buttonStyles = css({
  '&:is(:focus-visible, [data-focus-visible]) > span': {
    outlineColor: 'border.focus',
    outlineOffset: '3px',
    outlineStyle: 'solid',
    outlineWidth: '3px',
  },
  _focusVisible: { outline: 'none' },
  alignItems: 'center',
  backgroundColor: 'transparent',
  color: 'text',
  cursor: 'pointer',
  marginInline: '-9px',
  listStyle: 'none',
  '&::-webkit-details-marker': { display: 'none' },
  _hover: { backgroundColor: 'bg.slip' },
  borderRadius: 'round',
  display: 'inline-flex',
  flexShrink: 0,
  height: '44px',
  justifyContent: 'center',
  padding: '0',
  width: '44px',
});

const holderStyles = css({
  alignItems: 'center',
  borderRadius: 'round',
  display: 'flex',
  height: '32px',
  justifyContent: 'center',
  width: '32px',
});

interface MessageBoxProps extends Omit<
  ComponentProps<'textarea'>,
  'children' | 'className' | 'style'
> {
  readonly menuRef: Ref<HTMLDetailsElement>;
  readonly menu: ReactNode;
  readonly secondaryAction?: ReactNode;
  readonly sendLabel?: string | undefined;
  readonly isSendDisabled: boolean;
}

export function MessageBox(props: MessageBoxProps): ReactNode {
  const { menuRef, menu, secondaryAction, sendLabel, isSendDisabled, ...inputProps } = props;

  return (
    <div className={formStyles}>
      <div className={faceStyles} data-labelled={sendLabel === undefined ? undefined : ''}>
        <details className={css({ position: 'relative' })} ref={menuRef}>
          <summary aria-label="Attach or dictate" className={buttonStyles}>
            <span className={holderStyles}>
              <Icon name="add" size="26" />
            </span>
          </summary>
          {menu}
        </details>
        <textarea {...inputProps} className={inputStyles} />
        {secondaryAction}
        {sendLabel === undefined ? (
          <Send disabled={isSendDisabled} type="submit" />
        ) : (
          <Pressable
            disabled={isSendDisabled}
            label={sendLabel}
            kind="pink"
            size="small"
            type="submit"
          />
        )}
      </div>
    </div>
  );
}
